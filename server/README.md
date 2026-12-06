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
