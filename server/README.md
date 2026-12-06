# 服务端（进度保存接口）

做题记录保存在服务器的 SQLite 中，由 `api/api.py` 提供接口。

## 部署结构

服务器上的目录 `~/apps/cad-quiz/` 结构如下：

```text
docker-compose.yml   # web（nginx）+ api（Python）
nginx.conf           # 静态页面 + /api/ 反向代理
api/                 # 接口源码与 Dockerfile（本目录）
site/                # 静态页面：从仓库根目录复制 index.html、styles.css、app.js、data/
```

## 更新步骤

```bash
# 1. 把仓库根目录的页面文件复制到 site/
# 2. 上传到服务器后执行
docker compose up -d --build
```

## 接口

- `GET  /api/data`：返回全部记录 `{key: value}`
- `PUT  /api/data/<key>`：保存一条记录，key 必须以 `cadquiz.v1.` 开头，body 为 JSON
- `GET  /api/health`：健康检查

## 导入题库

题库以 SQLite 为准。`data/banks.js` 由 `scripts/build_data.py` 生成，导入命令：

```bash
# 在服务器上（seed/ 目录里放 banks.js）
docker compose exec api python /app/api.py import-banks /seed/banks.js
```

导入会替换题库内容，但不影响做题记录（`kv` 表）。题目 ID 保持不变，已有记录仍然有效。
