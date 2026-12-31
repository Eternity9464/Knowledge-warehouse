# 运维知识工作台

访问：`http://10.18.4.11:8088/`。管理员账号为 `admin`，初始密码由部署时单独设置；登录后可在侧栏点击“修改密码”。

## 使用

登录后可使用三个页面：

- **配置总览**：按设备类型、品牌和型号浏览网络设备配置，可搜索、新增、编辑、复制和删除。设备类型可自由录入，例如交换机、路由器、防火墙、无线 AP，或自定义类型。升级时原有配置自动归入“交换机”。
- **网址收藏**：保存网址、分类和说明，可搜索、打开、复制网址、编辑和删除。分类可从已添加的分类中选择，也可输入新分类。仅接受 HTTP/HTTPS 网址。
- **文件存储**：多选或拖放上传文件，上传时可选择已有分类或输入新分类，也可修改已有文件的分类；支持按文件名、分类和类型筛选、下载或删除。文档、表格、图片、配置、代码、压缩包等文件均可保存；单文件最大 200 MB。复制按钮会直接复制不超过 10 MB 的文本、配置和代码内容；PDF、Word 等其他文件可通过 Windows 复制助手放入系统文件剪贴板，然后在聊天窗口按 Ctrl+V 作为附件发送。下载以附件方式提供，不在浏览器中执行上传内容。

要在 Windows 电脑使用文件附件复制，先在该电脑运行一次 `client-helper/Install-CopyHelper.ps1`。首次点击网页的复制按钮时，允许浏览器打开“Knowledge Warehouse File Copy”。助手只从当前知识库下载短时签名授权的文件，暂存在 `%LOCALAPPDATA%/KnowledgeWarehouse/ClipboardFiles`，下次使用时清理超过 7 天的缓存。每台需要复制附件的电脑都要单独安装。

## 部署与数据

项目目录：`/opt/switch-config-kb`。SQLite 数据库：`/opt/switch-config-kb/data/knowledge.db`，文件内容存储在 `/opt/switch-config-kb/data/files/`。整个 `data` 目录由 Docker 挂载到容器的 `/data`，重建容器不会删除数据。配置文件 `.env` 存储会话密钥和首次启动使用的管理员密码哈希，权限应保持 `600`。启动后当前密码哈希保存在数据库的 `admin_auth` 表中；网页改密立即生效，无需重启容器，并使其他设备的旧会话失效。备份与恢复密码时应以数据库为准。

首次部署需先创建 `.env`，脚本会交互式设置 `admin` 密码并写入密码哈希，不会覆盖已有密钥。把 `compose.yaml` 中的绑定 IP 改成目标服务器地址后启动：

```sh
python3 init_env.py
docker compose up -d --build
```

后续更新：

```sh
cd /opt/switch-config-kb
docker compose up -d --build
docker compose ps
```

备份数据库时使用 SQLite 在线备份接口，避免直接复制正在写入的 WAL 文件。同时备份 `data/files/` 中的文件：

```sh
python3 - <<'PY'
import sqlite3
with sqlite3.connect('/opt/switch-config-kb/data/knowledge.db') as source:
    with sqlite3.connect('/opt/switch-config-kb/data/knowledge-backup.db') as target:
        source.backup(target)
PY
```

当前服务绑定 `10.18.4.11:8088`，使用内网 HTTP。若开放给不可信网络，应在反向代理配置 HTTPS，并把 `.env` 中的 `COOKIE_SECURE` 设为 `true` 后重建容器。
