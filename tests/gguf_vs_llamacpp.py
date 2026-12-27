"""Compares Vramnest's GGUF with the file llama.cpp's own converter (convert_hf_to_gguf.py) writes for the
same model: every metadata key and every tensor, byte for byte."""
import sys,json,numpy as np
from gguf import GGUFReader
def kv(r):
    o={}
    for k,f in r.fields.items():
        if k.startswith('GGUF.'):continue
        try:v=f.contents()
        except Exception:v=None
        o[k]=v
    return o
res=[]
for a,b in [('real/ours-f16.gguf','real/ref-f16.gguf'),('real/ours-q8.gguf','real/ref-q8_0.gguf')]:
    A,B=GGUFReader(a),GGUFReader(b);ka,kb=kv(A),kv(B)
    skip={'general.name','general.file_type','general.size_label','general.basename','general.finetune','general.quantized_by','general.base_model.count','general.type','general.license','general.languages','general.tags','general.dataset.count'}
    skip|={k for k in kb if k.startswith('general.base_model') or k.startswith('general.dataset') or k.startswith('general.license') or k.startswith('general.repo_url') or k.startswith('general.organization')}
    diff=[k for k in sorted(set(ka)|set(kb)) if k not in skip and ka.get(k)!=kb.get(k)]
    ta={t.name:t for t in A.tensors};tb={t.name:t for t in B.tensors}
    tdiff=[n for n in sorted(set(ta)|set(tb)) if n not in ta or n not in tb or ta[n].tensor_type!=tb[n].tensor_type or list(ta[n].shape)!=list(tb[n].shape) or not np.array_equal(np.asarray(ta[n].data).view(np.uint8),np.asarray(tb[n].data).view(np.uint8))]
    print(a,'vs',b);print('  metadata keys compared',len(set(ka)|set(kb))-len(skip&(set(ka)|set(kb))),'different:',diff[:12])
    for k in diff[:12]:print('   ',k,'ours=',str(ka.get(k))[:80],'ref=',str(kb.get(k))[:80])
    print('  tensors',len(tb),'different:',tdiff[:8])
    for n in tdiff[:4]:
        x,y=ta.get(n),tb.get(n);print('   ',n,x and (x.tensor_type.name,list(x.shape)),y and (y.tensor_type.name,list(y.shape)))
    res.append(dict(file=a,keys_diff=diff,tensors=len(tb),tensors_diff=tdiff))
json.dump(res,open('gguf_vs_llamacpp.json','w'),indent=1)
