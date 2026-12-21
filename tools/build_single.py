"""app/ 폴더의 프로그램을 더블클릭으로 열리는 HTML 파일 하나로 합친다.
라이브러리(d3, topojson-client, geographiclib)와 세계 지도 데이터를 파일 안에 넣어서 인터넷 없이도 동작한다.
사용법: python3 tools/build_single.py <node_modules 경로> <출력 파일>"""
import re, sys, pathlib

root = pathlib.Path(__file__).resolve().parent.parent
app = root / 'app'
nm = pathlib.Path(sys.argv[1])
out = pathlib.Path(sys.argv[2])

def lib(p):
    return (nm / p).read_text(encoding='utf-8').replace('</script', '<\\/script')

def module(name):
    s = (app / name).read_text(encoding='utf-8')
    s = re.sub(r'^import[\s\S]*?;\s*$', '', s, flags=re.M)   # import 문 제거
    s = re.sub(r'^export\s+', '', s, flags=re.M)             # export 키워드 제거
    return f'// ===== {name} =====\n' + s

html = (app / 'index.html').read_text(encoding='utf-8')
css = (app / 'style.css').read_text(encoding='utf-8')
land = (nm / 'world-atlas/land-110m.json').read_text(encoding='utf-8')

code = '\n'.join(module(n) for n in ['geo.js', 'airports.js', 'wind.js', 'trip.js', 'countries.js', 'typhoon.js', 'scene.js', 'app.js'])
code = re.sub(r"d3\.json\('[^']*land-110m\.json'\)", 'Promise.resolve(LAND_TOPO)', code)
countries = (nm / 'world-atlas/countries-110m.json').read_text(encoding='utf-8')
code = re.sub(r"d3\.json\('[^']*countries-110m\.json'\)", 'Promise.resolve(COUNTRIES_TOPO)', code)
code = f'const LAND_TOPO = {land};\nconst COUNTRIES_TOPO = {countries};\n' + code

html = html.replace('<link rel="stylesheet" href="style.css">', f'<style>\n{css}\n</style>')
scripts = re.compile(r'<script src="[^"]+"></script>\s*|<script type="module" src="app.js"></script>')
html = scripts.sub('', html)
bundle = (
    f'<script>\n{lib("d3/dist/d3.min.js")}\n</script>\n'
    f'<script>\n{lib("topojson-client/dist/topojson-client.min.js")}\n</script>\n'
    f'<script>\n{lib("geographiclib-geodesic/geographiclib-geodesic.min.js")}\n</script>\n'
    f'<script>\n(() => {{\n{code}\n}})();\n</script>\n'
)
html = html.replace('</body>', bundle + '</body>')
out.write_text(html, encoding='utf-8')
print(out, f'{out.stat().st_size/1024:.0f} KB')
