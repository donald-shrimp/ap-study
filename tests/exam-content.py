"""Validate optional sessions independently of packaging and catalog ordering."""
from pathlib import Path
import json, sys, unittest
ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'tools'))
from exam_sessions import compile_exam_sessions

questions=[dict(id=id,examPartId=part,packId=pack,number=n,chapter='intro',topicId='one')
           for id,part,pack,n in [('b','one','two',4),('a','one','first',1),
                                  ('original','one','other',2),('foreign','two','first',1)]]
exam=dict(examPartId='one',id='first',order=1,label='初回',kind='published',packs=['first','two'])

class ExamSessions(unittest.TestCase):
    def compile(self,*rows):
        return compile_exam_sessions(list(rows),questions,[],[])

    def test_membership(self):
        self.assertEqual(self.compile(),[])
        result=self.compile(exam)
        self.assertEqual([m['id'] for m in result[0]['items']],['a','b'])
        self.assertEqual([m['number'] for m in result[0]['items']],[1,4])
        self.assertEqual(len(self.compile(exam,dict(exam,examPartId='two',packs=['first']))),2)
        explicit=dict(exam,packs=[],items=[dict(id='b',number='1-2',order=2),dict(id='a',number='1-1',order=1)],partial=True)
        self.assertEqual(self.compile(explicit)[0]['items'][0]['number'],'1-1')

    def test_invalid(self):
        for rows in [[exam,exam],[dict(exam,kind='chapter')],[dict(exam,packs=['unknown'])],
                     [dict(exam,items=[dict(id='foreign',number=7)])],[dict(exam,items=[dict(id='a',number=3)])],
                     [dict(exam,items=[dict(id='original',number=4)])],[dict(exam,examPartId='missing')],
                     [exam,dict(exam,id='new',packs=['other'])]]:
            with self.subTest(rows=rows),self.assertRaises(ValueError):
                self.compile(*rows)

    def test_real_manifests(self):
        for q,expected in [('ap',[10,8]),('fp2',[4,4]),('ab730',[0])]:
            manifest=json.loads((ROOT/'data/qualifications'/q/'manifest.json').read_text(encoding='utf8'))
            sessions=manifest.get('examSessions',[])
            self.assertEqual([sum(e['examPartId']==p['examPartId'] for e in sessions)
                              for p in manifest['studyTargets']],expected)
            for part in manifest['studyTargets']:
                rows=[e for e in sessions if e['examPartId']==part['examPartId']]
                if rows:
                    self.assertEqual(sum(len(e['items']) for e in rows),part['count'])
                    self.assertEqual(rows[0]['label'],'2025年秋期' if q=='ap' else '2026年5月公表')

if __name__=='__main__':
    unittest.main()
