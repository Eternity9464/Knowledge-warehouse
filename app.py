import os
import re
import secrets
import sqlite3
import uuid
from datetime import datetime, timezone
from functools import wraps
from pathlib import Path
from urllib.parse import urlsplit

from flask import Flask, abort, jsonify, request, send_file, send_from_directory, session
from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from werkzeug.security import check_password_hash, generate_password_hash

BASE = Path(__file__).resolve().parent
DATA = Path(os.environ.get("DATA_DIR", "/data"))
DATA.mkdir(parents=True, exist_ok=True)
DB = DATA / "knowledge.db"
FILES = DATA / "files"
FILES.mkdir(parents=True, exist_ok=True)
MAX_FILE_SIZE = 200 * 1024 * 1024
COPY_TOKEN_AGE = 120

app = Flask(__name__, static_folder=None)
app.config.update(
    SECRET_KEY=os.environ["SECRET_KEY"],
    SESSION_COOKIE_HTTPONLY=True,
    SESSION_COOKIE_SAMESITE="Lax",
    SESSION_COOKIE_SECURE=os.environ.get("COOKIE_SECURE") == "true",
    PERMANENT_SESSION_LIFETIME=60 * 60 * 12,
    MAX_CONTENT_LENGTH=MAX_FILE_SIZE + 1024 * 1024,
)
PASSWORD_HASH = os.environ["ADMIN_PASSWORD_HASH"]


def connect():
    db = sqlite3.connect(DB, timeout=10)
    db.row_factory = sqlite3.Row
    db.execute("PRAGMA busy_timeout = 10000")
    return db


with connect() as db:
    db.execute("PRAGMA journal_mode=WAL")
    db.execute("""CREATE TABLE IF NOT EXISTS entries (
        id INTEGER PRIMARY KEY,
        device_type TEXT NOT NULL DEFAULT '交换机',
        brand TEXT NOT NULL,
        model TEXT NOT NULL,
        title TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        version TEXT NOT NULL DEFAULT '',
        tags TEXT NOT NULL DEFAULT '',
        content TEXT NOT NULL,
        notes TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )""")
    if "device_type" not in {row["name"] for row in db.execute("PRAGMA table_info(entries)")}:
        db.execute("ALTER TABLE entries ADD COLUMN device_type TEXT NOT NULL DEFAULT '交换机'")
    db.execute("CREATE INDEX IF NOT EXISTS idx_entries_brand_model ON entries(brand, model)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_entries_type_brand_model ON entries(device_type, brand, model)")
    db.execute("CREATE TABLE IF NOT EXISTS login_attempts (ip TEXT NOT NULL, attempted_at INTEGER NOT NULL)")
    db.execute("CREATE INDEX IF NOT EXISTS idx_login_attempts ON login_attempts(ip, attempted_at)")
    db.execute("CREATE TABLE IF NOT EXISTS admin_auth (id INTEGER PRIMARY KEY CHECK (id = 1), password_hash TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0)")
    db.execute("INSERT OR IGNORE INTO admin_auth (id, password_hash) VALUES (1, ?)", (PASSWORD_HASH,))
    db.execute("""CREATE TABLE IF NOT EXISTS bookmarks (
        id INTEGER PRIMARY KEY,
        title TEXT NOT NULL,
        url TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        description TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
    )""")
    db.execute("""CREATE TABLE IF NOT EXISTS files (
        id TEXT PRIMARY KEY,
        filename TEXT NOT NULL,
        stored_name TEXT NOT NULL UNIQUE,
        size INTEGER NOT NULL,
        mime TEXT NOT NULL,
        category TEXT NOT NULL DEFAULT '',
        uploaded_at TEXT NOT NULL
    )""")
    if "category" not in {row["name"] for row in db.execute("PRAGMA table_info(files)")}:
        try:
            db.execute("ALTER TABLE files ADD COLUMN category TEXT NOT NULL DEFAULT ''")
        except sqlite3.OperationalError as error:
            if "duplicate column name" not in str(error):
                raise


@app.after_request
def headers(response):
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "same-origin"
    response.headers["Cache-Control"] = "no-store" if request.path.startswith("/api/") else "no-cache"
    response.headers["Content-Security-Policy"] = "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'"
    return response


def require_auth(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not session_is_current():
            return jsonify(error="请先登录"), 401
        return fn(*args, **kwargs)
    return wrapped


def current_auth():
    with connect() as db:
        return db.execute("SELECT password_hash, version FROM admin_auth WHERE id = 1").fetchone()


def session_is_current():
    return session.get("user") == "admin" and session.get("auth_version", 0) == current_auth()["version"]


def require_csrf(fn):
    @wraps(fn)
    def wrapped(*args, **kwargs):
        if not secrets.compare_digest(request.headers.get("X-CSRF-Token", ""), session.get("csrf", "!")):
            return jsonify(error="会话验证失败，请刷新页面后重试"), 403
        return fn(*args, **kwargs)
    return wrapped


@app.get("/health")
def health():
    with connect() as db:
        db.execute("SELECT 1").fetchone()
    return jsonify(status="ok")


@app.get("/")
def index():
    return send_from_directory(BASE / "static", "index.html")


@app.get("/static/<path:name>")
def static_file(name):
    return send_from_directory(BASE / "static", name)


@app.get("/api/session")
def get_session():
    authenticated = session_is_current()
    if not authenticated:
        session.clear()
    return jsonify(authenticated=authenticated, csrf=session.get("csrf") if authenticated else None)


@app.post("/api/login")
def login():
    data = request.get_json(silent=True) or {}
    ip = request.remote_addr or "unknown"
    now = int(datetime.now(timezone.utc).timestamp())
    with connect() as db:
        db.execute("DELETE FROM login_attempts WHERE attempted_at < ?", (now - 900,))
        failures = db.execute("SELECT COUNT(*) FROM login_attempts WHERE ip = ?", (ip,)).fetchone()[0]
    if failures >= 5:
        return jsonify(error="登录尝试过多，请 15 分钟后重试"), 429
    auth = current_auth()
    if data.get("username") != "admin" or not check_password_hash(auth["password_hash"], str(data.get("password", ""))):
        with connect() as db:
            db.execute("INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)", (ip, now))
        return jsonify(error="用户名或密码不正确"), 401
    with connect() as db:
        db.execute("DELETE FROM login_attempts WHERE ip = ?", (ip,))
    session.clear()
    session.permanent = True
    session["user"] = "admin"
    session["auth_version"] = auth["version"]
    session["csrf"] = secrets.token_urlsafe(32)
    return jsonify(authenticated=True, csrf=session["csrf"])


@app.post("/api/password")
@require_auth
@require_csrf
def change_password():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        abort(400, "请求格式无效")
    current = data.get("current_password")
    new = data.get("new_password")
    confirm = data.get("confirm_password")
    if not all(isinstance(value, str) for value in (current, new, confirm)):
        abort(400, "请填写当前密码和新密码")
    if len(new) < 12 or len(new) > 128:
        abort(400, "新密码需要 12 到 128 位")
    if new != confirm:
        abort(400, "两次输入的新密码不一致")
    if current == new:
        abort(400, "新密码不能与当前密码相同")
    ip = request.remote_addr or "unknown"
    now = int(datetime.now(timezone.utc).timestamp())
    with connect() as db:
        db.execute("DELETE FROM login_attempts WHERE attempted_at < ?", (now - 900,))
        failures = db.execute("SELECT COUNT(*) FROM login_attempts WHERE ip = ?", (ip,)).fetchone()[0]
    if failures >= 5:
        return jsonify(error="尝试次数过多，请 15 分钟后重试"), 429
    auth = current_auth()
    if not check_password_hash(auth["password_hash"], current):
        with connect() as db:
            db.execute("INSERT INTO login_attempts (ip, attempted_at) VALUES (?, ?)", (ip, now))
        return jsonify(error="当前密码不正确"), 400
    new_hash = generate_password_hash(new, method="pbkdf2:sha256:600000")
    with connect() as db:
        cursor = db.execute("UPDATE admin_auth SET password_hash = ?, version = version + 1 WHERE id = 1 AND version = ?", (new_hash, auth["version"]))
        if cursor.rowcount != 1:
            return jsonify(error="密码已在其他会话更新，请重新登录"), 409
        version = db.execute("SELECT version FROM admin_auth WHERE id = 1").fetchone()[0]
        db.execute("DELETE FROM login_attempts WHERE ip = ?", (ip,))
    session["auth_version"] = version
    session["csrf"] = secrets.token_urlsafe(32)
    return jsonify(ok=True, csrf=session["csrf"])


@app.post("/api/logout")
@require_auth
@require_csrf
def logout():
    session.clear()
    return jsonify(ok=True)


@app.get("/api/entries")
@require_auth
def list_entries():
    with connect() as db:
        rows = db.execute("SELECT id, device_type, brand, model, title, category, version, tags, content, notes, created_at, updated_at FROM entries ORDER BY device_type COLLATE NOCASE, brand COLLATE NOCASE, model COLLATE NOCASE, updated_at DESC").fetchall()
    return jsonify(entries=[dict(row) for row in rows])


FIELDS = {"device_type": 80, "brand": 80, "model": 100, "title": 160, "category": 80, "version": 80, "tags": 200, "content": 200000, "notes": 10000}
REQUIRED = ("device_type", "brand", "model", "title", "content")


def validate(data):
    if not isinstance(data, dict):
        abort(400, "请求格式无效")
    clean = {}
    for field, maximum in FIELDS.items():
        value = data.get(field, "")
        if not isinstance(value, str):
            abort(400, f"{field} 必须是文本")
        value = value.strip() if field != "content" else value.rstrip()
        if len(value) > maximum:
            abort(400, f"{field} 内容过长")
        if field in REQUIRED and not value.strip():
            abort(400, f"请填写{field}")
        clean[field] = value
    for field in ("device_type", "brand", "model"):
        if re.search(r"[\x00-\x1f]", clean[field]):
            abort(400, f"{field} 包含无效字符")
    return clean


@app.post("/api/entries")
@require_auth
@require_csrf
def create_entry():
    data = validate(request.get_json(silent=True))
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with connect() as db:
        cursor = db.execute("INSERT INTO entries (device_type, brand, model, title, category, version, tags, content, notes, created_at, updated_at) VALUES (:device_type, :brand, :model, :title, :category, :version, :tags, :content, :notes, :created_at, :updated_at)", {**data, "created_at": now, "updated_at": now})
        entry = db.execute("SELECT * FROM entries WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return jsonify(entry=dict(entry)), 201


@app.put("/api/entries/<int:entry_id>")
@require_auth
@require_csrf
def update_entry(entry_id):
    data = validate(request.get_json(silent=True))
    data["updated_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    data["id"] = entry_id
    with connect() as db:
        cursor = db.execute("UPDATE entries SET device_type=:device_type, brand=:brand, model=:model, title=:title, category=:category, version=:version, tags=:tags, content=:content, notes=:notes, updated_at=:updated_at WHERE id=:id", data)
        if cursor.rowcount == 0:
            return jsonify(error="条目不存在"), 404
        entry = db.execute("SELECT * FROM entries WHERE id = ?", (entry_id,)).fetchone()
    return jsonify(entry=dict(entry))


@app.delete("/api/entries/<int:entry_id>")
@require_auth
@require_csrf
def delete_entry(entry_id):
    with connect() as db:
        cursor = db.execute("DELETE FROM entries WHERE id = ?", (entry_id,))
        if cursor.rowcount == 0:
            return jsonify(error="条目不存在"), 404
    return jsonify(ok=True)


@app.get("/api/bookmarks")
@require_auth
def list_bookmarks():
    with connect() as db:
        rows = db.execute("SELECT * FROM bookmarks ORDER BY updated_at DESC, id DESC").fetchall()
    return jsonify(bookmarks=[dict(row) for row in rows])


def validate_bookmark(data):
    if not isinstance(data, dict):
        abort(400, "请求格式无效")
    clean = {}
    for field, maximum in {"title": 160, "url": 2000, "category": 80, "description": 2000}.items():
        value = data.get(field, "")
        if not isinstance(value, str) or len(value) > maximum:
            abort(400, f"{field} 格式无效或内容过长")
        clean[field] = value.strip()
    if not clean["title"] or not clean["url"]:
        abort(400, "请填写标题和网址")
    try:
        parsed = urlsplit(clean["url"])
    except ValueError:
        abort(400, "网址格式无效")
    if parsed.scheme.lower() not in ("http", "https") or not parsed.hostname or parsed.username or parsed.password or re.search(r"[\x00-\x20\\]", clean["url"]):
        abort(400, "网址必须是有效的 HTTP 或 HTTPS 地址")
    return clean


@app.post("/api/bookmarks")
@require_auth
@require_csrf
def create_bookmark():
    data = validate_bookmark(request.get_json(silent=True))
    now = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with connect() as db:
        cursor = db.execute("INSERT INTO bookmarks (title, url, category, description, created_at, updated_at) VALUES (:title, :url, :category, :description, :created_at, :updated_at)", {**data, "created_at": now, "updated_at": now})
        row = db.execute("SELECT * FROM bookmarks WHERE id = ?", (cursor.lastrowid,)).fetchone()
    return jsonify(bookmark=dict(row)), 201


@app.put("/api/bookmarks/<int:bookmark_id>")
@require_auth
@require_csrf
def update_bookmark(bookmark_id):
    data = validate_bookmark(request.get_json(silent=True))
    data.update(id=bookmark_id, updated_at=datetime.now(timezone.utc).isoformat(timespec="seconds"))
    with connect() as db:
        cursor = db.execute("UPDATE bookmarks SET title=:title, url=:url, category=:category, description=:description, updated_at=:updated_at WHERE id=:id", data)
        if cursor.rowcount == 0:
            return jsonify(error="收藏不存在"), 404
        row = db.execute("SELECT * FROM bookmarks WHERE id = ?", (bookmark_id,)).fetchone()
    return jsonify(bookmark=dict(row))


@app.delete("/api/bookmarks/<int:bookmark_id>")
@require_auth
@require_csrf
def delete_bookmark(bookmark_id):
    with connect() as db:
        cursor = db.execute("DELETE FROM bookmarks WHERE id = ?", (bookmark_id,))
        if cursor.rowcount == 0:
            return jsonify(error="收藏不存在"), 404
    return jsonify(ok=True)


@app.get("/api/files")
@require_auth
def list_files():
    with connect() as db:
        rows = db.execute("SELECT id, filename, size, mime, category, uploaded_at FROM files ORDER BY uploaded_at DESC, filename COLLATE NOCASE").fetchall()
    return jsonify(files=[dict(row) for row in rows])


def validate_file_category(value):
    if not isinstance(value, str) or len(value) > 80 or re.search(r"[\x00-\x1f]", value):
        abort(400, "分类格式无效或超过 80 个字符")
    return value.strip()


@app.post("/api/files")
@require_auth
@require_csrf
def upload_file():
    incoming = request.files.get("file")
    if incoming is None or not incoming.filename:
        return jsonify(error="请选择文件"), 400
    category = validate_file_category(request.form.get("category", ""))
    filename = incoming.filename.replace("\\", "/").rsplit("/", 1)[-1].strip()
    if not filename or len(filename) > 255 or re.search(r"[\x00-\x1f]", filename):
        return jsonify(error="文件名无效或过长"), 400
    file_id = uuid.uuid4().hex
    stored_name = file_id
    destination = FILES / stored_name
    size = 0
    try:
        with destination.open("xb") as output:
            while chunk := incoming.stream.read(1024 * 1024):
                size += len(chunk)
                if size > MAX_FILE_SIZE:
                    abort(413, "单个文件不能超过 200 MB")
                output.write(chunk)
        if size == 0:
            abort(400, "不支持空文件")
        mime = (incoming.mimetype or "application/octet-stream")[:120]
        uploaded_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
        with connect() as db:
            db.execute("INSERT INTO files (id, filename, stored_name, size, mime, category, uploaded_at) VALUES (?, ?, ?, ?, ?, ?, ?)", (file_id, filename, stored_name, size, mime, category, uploaded_at))
        return jsonify(file={"id": file_id, "filename": filename, "size": size, "mime": mime, "category": category, "uploaded_at": uploaded_at}), 201
    except Exception:
        destination.unlink(missing_ok=True)
        raise


@app.put("/api/files/<file_id>")
@require_auth
@require_csrf
def update_file(file_id):
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        abort(400, "请求格式无效")
    category = validate_file_category(data.get("category", ""))
    with connect() as db:
        cursor = db.execute("UPDATE files SET category = ? WHERE id = ?", (category, file_id))
        if cursor.rowcount == 0:
            return jsonify(error="文件不存在"), 404
        row = db.execute("SELECT id, filename, size, mime, category, uploaded_at FROM files WHERE id = ?", (file_id,)).fetchone()
    return jsonify(file=dict(row))


@app.get("/api/files/<file_id>/download")
@require_auth
def download_file(file_id):
    with connect() as db:
        row = db.execute("SELECT filename, stored_name FROM files WHERE id = ?", (file_id,)).fetchone()
    if row is None:
        return jsonify(error="文件不存在"), 404
    path = FILES / row["stored_name"]
    if not path.is_file():
        return jsonify(error="文件内容不存在"), 404
    response = send_file(path, as_attachment=True, download_name=row["filename"], mimetype="application/octet-stream")
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def file_copy_signer():
    return URLSafeTimedSerializer(app.secret_key, salt="file-copy-v1")


@app.post("/api/files/<file_id>/copy-token")
@require_auth
@require_csrf
def create_file_copy_token(file_id):
    with connect() as db:
        row = db.execute("SELECT filename FROM files WHERE id = ?", (file_id,)).fetchone()
    if row is None:
        return jsonify(error="文件不存在"), 404
    return jsonify(token=file_copy_signer().dumps(file_id), filename=row["filename"])


@app.get("/api/file-copy/download")
def download_file_with_copy_token():
    token = request.headers.get("X-File-Copy-Token", "")
    try:
        file_id = file_copy_signer().loads(token, max_age=COPY_TOKEN_AGE)
    except SignatureExpired:
        return jsonify(error="复制请求已过期，请在页面重新点击复制"), 410
    except BadSignature:
        return jsonify(error="复制请求无效"), 403
    with connect() as db:
        row = db.execute("SELECT filename, stored_name FROM files WHERE id = ?", (file_id,)).fetchone()
    if row is None:
        return jsonify(error="文件不存在"), 404
    path = FILES / row["stored_name"]
    if not path.is_file():
        return jsonify(error="文件内容不存在"), 404
    return send_file(path, as_attachment=True, download_name=row["filename"], mimetype="application/octet-stream")


@app.delete("/api/files/<file_id>")
@require_auth
@require_csrf
def delete_file(file_id):
    with connect() as db:
        row = db.execute("SELECT stored_name FROM files WHERE id = ?", (file_id,)).fetchone()
        if row is None:
            return jsonify(error="文件不存在"), 404
        (FILES / row["stored_name"]).unlink(missing_ok=True)
        db.execute("DELETE FROM files WHERE id = ?", (file_id,))
    return jsonify(ok=True)


@app.errorhandler(400)
@app.errorhandler(404)
@app.errorhandler(413)
def api_error(error):
    if request.path.startswith("/api/"):
        return jsonify(error=error.description), error.code
    return error
