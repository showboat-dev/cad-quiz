"""Build a self-contained, local-progress-only copy of the quiz interface."""
import json
from pathlib import Path

root = Path(__file__).resolve().parents[1]
private = root / 'private'
bank = json.loads((private / 'bank.json').read_text(encoding='utf8'))
assert bank['id'] == 'snpro' and len(bank['questions']) == 233
app = (root / 'app.js').read_text(encoding='utf8')
start = app.index('  function remoteSet(')
end = app.index('  function saveExcluded()', start)
app = app[:start] + '''  function remoteSet() {}
  function syncFromServer() {return Promise.resolve();}
  function loadBanks() {return Promise.resolve();}
''' + app[end:]
app = app.replace('cadquiz.v1.', 'personal.cad.v1.').replace("language: 'both'", "language: 'en'")
assert 'fetch(' not in app
page = (root / 'index.html').read_text(encoding='utf8')
style = (root / 'styles.css').read_text(encoding='utf8')
page = page.replace('<link rel="stylesheet" href="styles.css">', '<style>'+style+'\n.language-switch{display:none!important}</style>')
page = page.replace('<title>CAD 刷题</title>', '<title>CAD · SNPro 233</title>')
page = page.replace('<script src="data/banks.js"></script>', '<script>window.BANKS='+json.dumps([bank],ensure_ascii=False).replace('<',r'\u003c')+';</script>')
for name, code in [('scripts/html2canvas.min.js',(root/'scripts/html2canvas.min.js').read_text()),('app.js',app)]:
    page = page.replace('<script src="'+name+'"></script>', '<script>'+code.replace('</script',r'<\/script')+'\n</script>')
page = page.replace('</body>', '<footer style="text-align:center;padding:16px"><a href="https://snpro.jobs/servicenow-cad-practice-exam" target="_blank" rel="noreferrer">来源 · SNPro.jobs</a> · 仅供个人练习 · 进度保存在当前浏览器</footer></body>')
(private/'CAD-233.html').write_text(page,encoding='utf8')
