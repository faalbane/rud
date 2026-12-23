# join.py [worktree]: joins every conflict in which the two sides changed different places of the same lines (word by word, three-way); leaves alone and names those where both changed the same words
import re,sys,difflib,subprocess
W=sys.argv[1] if len(sys.argv)>1 else "."; run=lambda *a: subprocess.run(['git','-C',W,*a],capture_output=True,text=True).stdout
def words(s): return re.findall(r"\w+|\s+|[^\w\s]",s)
def edits(A,B): return [(i1,i2,B[j1:j2]) for t,i1,i2,j1,j2 in difflib.SequenceMatcher(None,A,B,autojunk=False).get_opcodes() if t!='equal']
def join(o,b,t):
    A=words(b); E=[(x,'o') for x in edits(A,words(o))]+[(x,'t') for x in edits(A,words(t))]; E.sort(key=lambda e:(e[0][0],e[0][1])); out=[]; at=0; last=None
    for (i,k,new),who in E:
        if last and (i<last[1] or (i==last[1] and i==last[0] and k==i)) and last[2]!=who:
            if (last[0],last[1],last[3])==(i,k,new): continue
            return None
        out+=A[at:i]; out+=new; at=k; last=(i,k,who,new)
    return ''.join(out+A[at:])
left=0
for f in run('diff','--name-only','--diff-filter=U').split():
    subprocess.run(['git','-C',W,'checkout','--conflict=diff3','--',f]); s=open(f"{W}/{f}").read(); bad=[0]
    def one(m):
        r=join(*m.groups())
        if r is None: bad[0]+=1; return m.group(0)
        return r
    s=re.sub(r"<<<<<<< [^\n]*\n(.*?)\|\|\|\|\|\|\| [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n",one,s,flags=re.S); open(f"{W}/{f}",'w').write(s); print(f,'joined' if not bad[0] else f'{bad[0]} left'); left+=bad[0]
sys.exit(1 if left else 0)
