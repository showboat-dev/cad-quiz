"""Convert a saved SNPro CAD practice page to a separate personal quiz bank."""
import html
import json
import re
import sys
from pathlib import Path


def parse(page):
    def plain(s):
        return html.unescape(re.sub('<[^>]+>', '', s)).strip()

    questions = []
    for article in re.findall(r'<article>(.*?)</article>', page, re.S):
        title = re.search(r'<h3>Q(\d+)\. (.*?)</h3>', article, re.S)
        if not title:
            continue
        n = int(title[1])
        options = [{'k': k, 't': plain(t)} for k, t in
                   re.findall(r'<li>([A-H])\. (.*?)</li>', article, re.S)]
        match = re.search(r'<strong>Answer:</strong> ([A-H, ]+)</p>\s*<p>(.*?)</p>', article, re.S)
        if not match or n != len(questions)+1:
            raise ValueError(f'Invalid sequence or missing explanation at {n}')
        keys = ''.join(o['k'] for o in options)
        answer = match[1].split(', ')
        if (len(keys)<2 or keys!='ABCDEFGH'[:len(keys)] or not all(o['t'] for o in options)
                or not set(answer)<=set(keys) or len(answer)!=len(set(answer))
                or not plain(title[2]) or not plain(match[2])):
            raise ValueError(f'Invalid question {n}')
        refs = [html.unescape(u) for u in re.findall(r'href="(https://[^"]+)"', article)]
        questions.append(dict(id=f'snpro-{n}', q=plain(title[2]), options=options,
                              answer=answer, multi=len(answer)>1, notes=plain(match[2]), ref=refs))
    if len(questions)!=233:
        raise ValueError(f'Expected 233 questions, got {len(questions)}')
    return dict(id='snpro', name='CAD · SNPro', source='SNPro.jobs · EN', questions=questions)


if __name__ == '__main__':
    bank = parse(Path(sys.argv[1]).read_text(encoding='utf-8'))
    print(json.dumps(bank, ensure_ascii=False))
