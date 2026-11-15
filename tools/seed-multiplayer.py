#!/usr/bin/env python3
# M3 预置双开测试存档：幂等补一个 test2 角色（与 test1 同地图，供真机双开验收 + 探针）。
# world.json 被 .gitignore 忽略，本工具是权威复现入口。
import copy, json, os, sys
WORLD = os.environ.get('WORLD_FILE', '/workspace/hardtime/server/data/world.json')
CHECK = '--check-only' in sys.argv
def atomic(path, data):
    tmp = path + '.tmp'
    with open(tmp, 'w', encoding='utf-8') as f: json.dump(data, f, ensure_ascii=False, indent=2)
    os.replace(tmp, path)
def main():
    with open(WORLD, encoding='utf-8') as f: w = json.load(f)
    players = w.get('players', [])
    t1 = next((p for p in players if p.get('accountId') == 'test1'), None)
    if t1 is None:
        print('ABORT no test1 role'); sys.exit(2)
    t2 = next((p for p in players if p.get('accountId') == 'test2'), None)
    created = False
    if t2 is None:
        t2 = copy.deepcopy(t1)
        t2['accountId'] = 'test2'
        t2['id'] = 'pm3test2'
        t2['name'] = '联机测试二号'
        t2['mapId'] = t1.get('mapId', 'm1001')
        t2['mapX'] = t1.get('mapX', 50)
        t2['mapY'] = t1.get('mapY', 29)
        t2['money'] = 12345
        t2['gold'] = 0
        t2['createdAt'] = t1.get('createdAt', 0)
        players.append(t2)
        created = True
        if not CHECK: atomic(WORLD, w)
    out = {'created': created, 'players': len(players),
           'test1': {'id': t1['id'], 'accountId': 'test1', 'mapId': t1.get('mapId'), 'money': t1.get('money')},
           'test2': {'id': t2['id'], 'accountId': 'test2', 'mapId': t2.get('mapId'), 'money': t2.get('money')},
           'same_map': t1.get('mapId') == t2.get('mapId'),
           'world': WORLD, 'check_only': CHECK}
    print(json.dumps(out, ensure_ascii=False))
    if not out['same_map']: sys.exit(3)
if __name__ == '__main__': main()