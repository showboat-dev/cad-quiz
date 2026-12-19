# CAD 刷题

纯静态网页，无需安装服务器：双击 `index.html` 即可在浏览器中打开刷题。
答题进度保存在浏览器本地（localStorage），换浏览器不会同步。

## 功能
- 两个题库：`CAD 题库 122`（Excel）、`CAD 题库 151`（PDF）
- 题干、选项和解析提供中英双语，可切换中英、中文或英文显示
- 每个选项可单独标记“排除”，再次点击可恢复；标记保存在当前浏览器
- 单选即选即判；多选选择后点击"提交答案"
- 筛选：全部 / 未做 / 错题；可随机顺序；可按题号跳转
- 快捷键：`A`–`H` 选择，`Enter` 提交/下一题，`←` `→` 切换

## 更新题库
源文件在 `C:/Users/EZO2SZH/Downloads`，修改后运行：

    python scripts/build_data.py

会重新生成 `data/banks.js`，并从 `data/translations.json` 合并中英译文。

## 个人练习模式

将 SNPro CAD 练习页的完整 HTML 保存为本地文件，再运行以下命令。导入器校验 233 个题号、选项、答案和解析，按原页固定顺序编号。原站每次打乱的练习序号不能直接对应。

    mkdir -p private
    python3 scripts/import_snpro.py private/source.html > private/bank.json
    python3 scripts/build_personal.py

打开 private/CAD-233.html 可离线练习。private 目录不提交。Mac 上运行 bash deploy.command 会将独立页面部署到 SSH 别名 aliyun 所指服务器的 ~/apps/cad-quiz/personal-snpro，使用回环地址和 SSH 端口转发打开。需要两端端口 18733 空闲，远端安装 Python 3。每次运行会更新个人副本并开启会话。保持终端开启，按 Ctrl+C 结束。浏览器按来源保存进度，离线文件、隧道和原站各自独立。原站的 SQLite 和 8081 端口不变。
