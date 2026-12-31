"""Create the local Docker environment file without storing a plain password."""

import getpass
import hashlib
import os
import secrets
from pathlib import Path


target = Path(__file__).with_name(".env")
if target.exists():
    raise SystemExit(".env 已存在；不会覆盖现有密钥。")

password = getpass.getpass("设置 admin 密码（至少 12 位）：")
if len(password) < 12:
    raise SystemExit("密码至少需要 12 位。")
if password != getpass.getpass("再次输入密码："):
    raise SystemExit("两次密码不一致。")

salt = secrets.token_hex(16)
digest = hashlib.pbkdf2_hmac("sha256", password.encode(), salt.encode(), 600_000).hex()
key = secrets.token_urlsafe(48)
contents = f"SECRET_KEY={key}\nADMIN_PASSWORD_HASH='pbkdf2:sha256:600000${salt}${digest}'\n"
descriptor = os.open(target, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
with os.fdopen(descriptor, "w", encoding="utf-8") as output:
    output.write(contents)
print("已创建 .env，管理员账号为 admin。")
