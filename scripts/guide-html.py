# Builds a single dark HTML page (pictures inline) from docs/OWNER-GUIDE.md. Usage: python3 scripts/guide-html.py OUT.html
import re, base64, html, sys
md = open('docs/OWNER-GUIDE.md').read()
def inline(t):
    t = html.escape(t, quote=False)
    t = re.sub(r'!\[([^\]]*)\]\(img/([^)]+)\)', lambda m: '<img alt="%s" src="data:image/%s;base64,%s">' % (m[1], 'png' if m[2].endswith('png') else 'jpeg', base64.b64encode(open('docs/img/' + m[2], 'rb').read()).decode()), t)
    t = re.sub(r'\[([^\]]+)\]\(([^)]+)\)', r'<a href="\2" target="_blank">\1</a>', t)
    t = re.sub(r'\*\*([^*]+)\*\*', r'<b>\1</b>', t); t = re.sub(r'`([^`]+)`', r'<code>\1</code>', t); t = re.sub(r'(?<![*\w])\*([^*]+)\*(?![*\w])', r'<i>\1</i>', t)
    return t
out = []; L = md.split('\n'); i = 0
while i < len(L):
    l = L[i]
    if l.startswith('|'):
        rows = []
        while i < len(L) and L[i].startswith('|'):
            if not re.match(r'^\|[-| ]+\|$', L[i]): rows.append([c.strip() for c in L[i].strip('|').split('|')])
            i += 1
        out.append('<table>' + ''.join('<tr>' + ''.join(('<th>%s</th>' if k == 0 else '<td>%s</td>') % inline(c) for c in r) + '</tr>' for k, r in enumerate(rows)) + '</table>'); continue
    if l.startswith('# '): out.append('<h1>' + inline(l[2:]) + '</h1>')
    elif l.startswith('## '): out.append('<h2>' + inline(l[3:]) + '</h2>')
    elif l.strip() == '---': out.append('<hr>')
    elif re.match(r'^\d+\. ', l):
        items = []
        while i < len(L) and re.match(r'^\d+\. ', L[i]): items.append(inline(re.sub(r'^\d+\. ', '', L[i]))); i += 1
        out.append('<ol>' + ''.join('<li>' + x + '</li>' for x in items) + '</ol>'); continue
    elif l.startswith('- '):
        items = []
        while i < len(L) and L[i].startswith('- '): items.append(inline(L[i][2:])); i += 1
        out.append('<ul>' + ''.join('<li>' + x + '</li>' for x in items) + '</ul>'); continue
    elif l.strip(): out.append('<p>' + inline(l) + '</p>')
    i += 1
css = ':root{color-scheme:dark}body{font:16px/1.6 system-ui,"Segoe UI",sans-serif;max-width:860px;margin:0 auto;padding:20px;background:#17151a;color:#ebe7ef}a{color:#e0a458}h2{margin-top:34px;border-bottom:2px solid #e0a458;padding-bottom:4px}img{max-width:100%;border:1px solid #3a3541;border-radius:6px;margin:6px 0 14px}code{background:#2a2630;color:#f0d3a8;padding:1px 5px;border-radius:3px}table{border-collapse:collapse;width:100%;background:#211e25}td,th{border:1px solid #3a3541;padding:6px 8px;text-align:left;vertical-align:top}th{background:#2a2630}hr{border:0;border-top:1px solid #3a3541}b{color:#fff}i{color:#a39cab}'
open(sys.argv[1], 'w').write('<!doctype html><meta charset="utf-8"><title>Owner guide: no GitHub</title><style>' + css + '</style>' + '\n'.join(out))
