# conflicts.py [worktree]: every conflict there, word for word: what ours and what theirs changed against the common ancestor
import re,sys,difflib,subprocess
W=sys.argv[1] if len(sys.argv)>1 else "."; run=lambda *a: subprocess.run(['git','-C',W,*a],capture_output=True,text=True).stdout
def words(s): return re.findall(r"\w+|\s+|[^\w\s]",s)
def diff(a,b):
    A,B=words(a),words(b); out=[]
    for t,i1,i2,j1,j2 in difflib.SequenceMatcher(None,A,B,autojunk=False).get_opcodes():
        if t!='equal': out.append(f"   ..{''.join(A[max(0,i1-14):i1])}[-{''.join(A[i1:i2])}-]{{+{''.join(B[j1:j2])}+}}{''.join(A[i2:i2+8])}..")
    return '\n'.join(out)
for f in run('diff','--name-only','--diff-filter=U').split():
    subprocess.run(['git','-C',W,'checkout','--conflict=diff3','--',f]); s=open(f"{W}/{f}").read()
    for m in re.finditer(r"<<<<<<< [^\n]*\n(.*?)\|\|\|\|\|\|\| [^\n]*\n(.*?)=======\n(.*?)>>>>>>> [^\n]*\n",s,re.S):
        o,b,t=m.groups(); print(f"### {f}:{s[:m.start()].count(chr(10))+1}\n-- ours\n{diff(b,o)}\n-- theirs\n{diff(b,t)}")
