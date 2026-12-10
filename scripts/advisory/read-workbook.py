"""Read an XLSX without changing it. Usage: python read-workbook.py input.xlsx output.json"""
import sys, json, hashlib, datetime, collections, unicodedata, re
from pathlib import Path
import openpyxl

source, output = map(Path, sys.argv[1:3])
raw = source.read_bytes()
w = openpyxl.load_workbook(source, data_only=False)
cached = openpyxl.load_workbook(source, data_only=True)
months = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro']
keys = ['date','cadri','cadri_expiry','generator','mtr','certificate','residue','destination','weight','unit','annual_total','annual_limit','balance']
def typed(c):
    value = c.value
    if isinstance(value, (datetime.date, datetime.datetime)):
        value = value.isoformat()
    return {'value':value,'type':c.data_type,'format':c.number_format}
def display(c):
    v = c.value
    return v.strftime('%d/%m/%Y') if isinstance(v,(datetime.date,datetime.datetime)) else v
def normal(v):
    return ''.join(c for c in unicodedata.normalize('NFD',str(v or '').strip().lower()) if unicodedata.category(c)!='Mn')
def residue_key(v):
    n=normal(v)
    for prefix,key in [('oleo','oleo'),('cimento','refratario'),('tijolo','refratario'),('mix','mix'),('liquido','liquido'),('lixo el','eletronico'),('efluente','gordura'),('caixa de gordura','gordura'),('toalhas','toalhas'),('tapetes','tapetes'),('papel','papel'),('sucata','sucata'),('terra','terra')]:
        if n.startswith(prefix): return key
    return n

def cadri(v): return str(v or '-').strip()
snapshot=[]
entries=[]
for s in w:
    cells={c.coordinate:typed(c) for row in s for c in row if c.value is not None}
    notes={c.coordinate:{'text':c.comment.text,'author':c.comment.author} for row in s for c in row if c.comment}
    links={c.coordinate:c.hyperlink.target for row in s for c in row if c.hyperlink}
    snapshot.append({'name':s.title,'state':s.sheet_state,'rows':s.max_row,'columns':s.max_column,'cells':cells,'merges':list(map(str,s.merged_cells.ranges)),'comments':notes,'links':links,'images':len(s._images),'charts':len(s._charts)})
    if s.title in months:
        for row in s:
            if len(row)<13 or row[3].value in (None,'GERADOR') or row[6].value in (None,'RESÍDUO'): continue
            values=[display(c) for c in row[:13]]
            entries.append({'month':months.index(s.title)+1,'source_sheet':s.title,'source_row':row[0].row,'fields':dict(zip(keys,values))})

catalog=[]
if 'Resumo geral' in w:
    s=w['Resumo geral']
    for row in s.iter_rows(min_row=3):
        if row[3].value is None: continue
        f=[display(c) for c in row[:8]]
        matches=[e for e in entries if cadri(e['fields']['cadri'])==cadri(f[0]) and residue_key(e['fields']['residue'])==residue_key(f[3])]
        latest=matches[-1]['fields'] if matches else {}
        unit=latest.get('unit')
        if not unit:
            unit='kg' if isinstance(f[6],str) and 'kg' in f[6].lower() else None
        item={'id':f'general-{row[0].row}','cadri':f[0],'cadri_expiry':f[1],'ibama':f[2],'residue':f[3],'destination':f[4],'unit':unit,'annual_total':latest.get('annual_total',f[5]),'annual_limit':latest.get('annual_limit',f[6]),'balance':latest.get('balance',f[7]),'source_row':row[0].row}
        catalog.append(item)
        for e in matches: e['catalog_key']=item['id']
# Units of categories without movements are taken from the monthly summary only.
if 'Resumo mensal' in w:
    for row in w['Resumo mensal'].iter_rows(min_row=4):
        label=row[0].value
        if row[0].row==26: label='Toalhas industriais'
        if row[0].row==27: label='Tapetes industriais'
        for item in catalog:
            if cadri(item['cadri'])==cadri(row[1].value) and residue_key(item['residue'])==residue_key(label):
                if not item['unit']: item['unit']=row[16].value
                item['monthly_source_row']=row[0].row
issues=[]
for e in entries:
    if e['fields']['weight'] is not None and not e['fields']['unit']:
        issues.append({'sheet':e['source_sheet'],'cell':f"J{e['source_row']}",'message':'Peso preenchido sem unidade. Valor original preservado.'})
# Reconcile supplied monthly totals independently. Never rewrite the source.
if 'Resumo mensal' in w:
    for row in w['Resumo mensal'].iter_rows(min_row=4):
        values=[c.value for c in row[4:16] if isinstance(c.value,(int,float))]
        total=row[18].value
        if isinstance(total,(int,float)) and values and abs(sum(values)-total)>0.00001:
            issues.append({'sheet':'Resumo mensal','cell':row[18].coordinate,'message':f'Total informado ({total}) difere da soma dos meses ({round(sum(values),6)}). Ambos preservados.'})
# Keep conflicting labels visible instead of guessing corrections.
units=collections.defaultdict(set)
for e in entries:
    if e.get('catalog_key') and e['fields']['unit']: units[e['catalog_key']].add(normal(e['fields']['unit']))
for item in catalog:
    if len(units[item['id']])>1: issues.append({'sheet':'Resumo geral','cell':f"D{item['source_row']}",'message':'Há lançamentos deste resíduo em unidades diferentes. Os totais do painel são separados por unidade.'})
years={int(m.group(1)) for sheet in w for row in sheet for c in row if isinstance(c.value,str) and (m:=re.search(r' - (20\d{2})$',c.value.strip()))}
if len(years)!=1: raise ValueError('O ano do relatório não é inequívoco.')
for item in catalog:
    monthly=item.get('monthly_source_row')
    if not monthly: continue
    monthly_value=w['Resumo mensal'].cell(monthly,19).value
    general_value=w['Resumo geral'].cell(item['source_row'],6).value
    if isinstance(monthly_value,(int,float)) and isinstance(general_value,(int,float)) and abs(monthly_value-general_value)>0.00001:
        issues.append({'sheet':'Resumo geral','cell':f"F{item['source_row']}",'message':f'Total informado ({general_value}) difere do Resumo mensal ({monthly_value}). Ambos preservados.'})
result={'schema_version':1,'source_name':source.name,'sha256':hashlib.sha256(raw).hexdigest(),'size':len(raw),'year':next(iter(years)),'sheets':snapshot,'entries':entries,'catalog':catalog,'issues':issues,'nonempty_cells':sum(len(s['cells']) for s in snapshot)}
output.write_text(json.dumps(result,ensure_ascii=False,separators=(',',':')))
print(json.dumps({'sheets':len(snapshot),'cells':result['nonempty_cells'],'entries':len(entries),'catalog':len(catalog),'issues':issues,'months':dict(collections.Counter(e['month'] for e in entries))},ensure_ascii=False))
