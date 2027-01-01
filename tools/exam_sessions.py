"""Explicit exam membership. A delivery pack alone never creates a session."""
import re


def compile_exam_sessions(definitions, questions, cases, catalog):
    def require(ok, reason):
        if not ok:
            raise ValueError(f'Invalid exam session: {reason}')

    metadata = {entry['caseId']: entry for entry in catalog}
    materials = [q for q in questions if 'practice' in q.get('uses', ['practice']) and not q.get('diagnosticOnly')]
    materials += [{**case, **metadata.get(case['id'], {})} for case in cases]
    sessions, names, orders, assigned = [], set(), set(), set()
    require(isinstance(definitions, list), 'expected an array')
    for row in definitions:
        required = {'examPartId', 'id', 'label', 'kind', 'order'}
        require(isinstance(row, dict) and required <= row.keys() <= required | {'packs', 'items', 'partial'}, row)
        part, key = row['examPartId'], row['id']
        require(isinstance(key, str) and re.fullmatch('[A-Za-z0-9][A-Za-z0-9_-]{0,99}', key), key)
        require(isinstance(row['label'], str) and 0 < len(row['label'].strip()) <= 200, key)
        require(row['kind'] in ('held', 'published') and type(row.get('partial', False)) is bool, key)
        require(type(row['order']) is int and 0 <= row['order'] < 2**53, key)
        require((part, key) not in names and (part, row['order']) not in orders, key)
        names.add((part, key))
        orders.add((part, row['order']))
        pool = {m['id']: m for m in materials if m['examPartId'] == part}
        items, positions = [], set()
        packs = row.get('packs', [])
        explicit = row.get('items', [])
        require(isinstance(packs, list) and isinstance(explicit, list), key)
        selected = list(explicit)
        for pack in packs:
            batch = [m for m in pool.values() if m.get('packId') == pack]
            require(isinstance(pack, str) and pack and batch, f'{part}/{pack}')
            selected.extend({'id': m['id'], 'number': m.get('number')} for m in batch)
        require(0 < len(selected) <= 10000, key)
        for item in selected:
            require(isinstance(item, dict) and {'id', 'number'} <= item.keys() <= {'id', 'number', 'order'}, key)
            mid, number = item['id'], item['number']
            position = item.get('order', number)
            require(mid in pool and (part, mid) not in assigned, mid)
            require(type(number) is int and number > 0 or isinstance(number, str) and 0 < len(number.strip()) <= 30, mid)
            require(type(position) is int and 0 < position < 2**53 and position not in positions, mid)
            assigned.add((part, mid))
            positions.add(position)
            items.append({'id': mid, 'number': number, 'order': position})
        sessions.append({**{k: v for k, v in row.items() if k != 'packs'},
                         'items': sorted(items, key=lambda i: i['order'])})
    return sorted(sessions, key=lambda r: -r['order'])
