"""Runs llama.cpp's own converter (convert_hf_to_gguf.py) on the five test layouts and compares its output with
Vramnest's GGUF files, tensor by tensor and key by key. The test layouts use a 97-token stand-in tokenizer that
the converter cannot identify, so its vocabulary step is switched off here; the tokenizer part of our files is
compared on a real model instead (gguf_vs_llamacpp.py, SmolLM2-135M-Instruct)."""
import sys,os,json,subprocess,numpy as np
here=os.path.dirname(os.path.abspath(__file__));L=os.path.join(here,'real','lcpp');sys.path[:0]=[L,os.path.join(L,'gguf-py')]
if len(sys.argv)>1 and sys.argv[1]=='--convert':
    sys.argv=[sys.argv[0]]+sys.argv[2:];import convert_hf_to_gguf as C,conversion.base as B
    import conversion as K;g=K.get_model_class
    def nov(*a,**k):
        c=g(*a,**k);c.set_vocab=lambda self:None;return c
    K.get_model_class=C.get_model_class=nov;C.main();sys.exit(0)
from gguf import GGUFReader
def kv(r):
    o={}
    for k,f in r.fields.items():
        if k.startswith('GGUF.') or k.startswith('tokenizer.') or k.startswith('general.'):continue
        try:o[k]=f.contents()
        except Exception:o[k]=None
    return o
res=[];py=sys.executable
for case in sorted(os.listdir(os.path.join(here,'exp'))):
    d=os.path.join(here,'exp',case)
    if not os.path.isdir(os.path.join(d,'merged')):continue
    for ours,t in [('model-F32.gguf','f32'),('model-F16.gguf','f16'),('model-Q8_0.gguf','q8_0')]:
        ref=os.path.join(here,'real',f'lcpp-{case}-{t}.gguf')
        p=subprocess.run([py,__file__,'--convert',os.path.join(d,'merged'),'--outtype',t,'--outfile',ref],capture_output=True,text=True)
        if p.returncode:print('FAIL',case,t,'converter:',p.stderr.strip().splitlines()[-1][:200]);res.append(dict(case=case,type=t,ok=False,error=p.stderr.strip().splitlines()[-1][:300]));continue
        A,Bv=GGUFReader(os.path.join(d,ours)),GGUFReader(ref);ka,kb=kv(A),kv(Bv)
        kd=[k for k in sorted(set(ka)|set(kb)) if ka.get(k)!=kb.get(k)]
        ta={x.name:x for x in A.tensors};tb={x.name:x for x in Bv.tensors}
        td=[n for n in sorted(set(ta)|set(tb)) if n not in ta or n not in tb or ta[n].tensor_type!=tb[n].tensor_type or list(ta[n].shape)!=list(tb[n].shape) or not np.array_equal(np.asarray(ta[n].data).view(np.uint8),np.asarray(tb[n].data).view(np.uint8))]
        ok=not kd and not td;arch=next((k.split('.')[0] for k in kb if k.endswith('.block_count')),'?')
        print('PASS' if ok else 'FAIL',f'{case:24} {t:5} arch {arch:6} {len(tb)} tensors, {len(tb)-len([n for n in td if n in tb])} identical; {len(set(ka)|set(kb))} model keys, {len(kd)} different',(kd[:6],td[:4]) if not ok else '')
        for k in kd[:6]:print('     ',k,'ours',str(ka.get(k))[:60],'llama.cpp',str(kb.get(k))[:60])
        for n in td[:3]:x,y=ta.get(n),tb.get(n);print('     ',n,x and (x.tensor_type.name,list(x.shape)),y and (y.tensor_type.name,list(y.shape)))
        res.append(dict(case=case,type=t,arch=arch,ok=ok,tensors=len(tb),tensors_different=td,keys=len(set(ka)|set(kb)),keys_different=kd))
        del A,Bv,ta,tb;import gc;gc.collect()
        try:os.remove(ref)
        except OSError:pass
json.dump(res,open(os.path.join(here,'lcpp_layouts.json'),'w'),indent=1)
print(sum(r['ok'] for r in res),'of',len(res),'files identical to llama.cpp\'s converter')
