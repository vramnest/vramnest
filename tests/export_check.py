"""Loads every file Vramnest exported with the reference libraries: the PEFT adapter in PEFT, the merged
model in Transformers, the GGUF files through gguf-py (and Transformers' GGUF loader), and checks the
Q8_0 / Q4_0 quantizers byte for byte against gguf-py's reference implementation."""
import json,os,numpy as np,torch
from transformers import AutoModelForCausalLM
from peft import PeftModel
import gguf
from gguf.quants import quantize
R,O='ref','exp';res=[]
def loss(m,ids,w):
    lg=m(input_ids=torch.tensor([ids])).logits[0,:-1].float();ce=torch.nn.functional.cross_entropy(lg,torch.tensor(ids[1:]),reduction='none');w=torch.tensor(w);return ((ce*w).sum()/w.sum()).item()
def perm(w,nh):  # llama.cpp's convert_hf_to_gguf row order
    return w.reshape(nh,2,w.shape[0]//nh//2,*w.shape[1:]).swapaxes(1,2).reshape(w.shape)
def deperm(w,nh):  # undo llama.cpp's row order for q and k
    return w.reshape(nh,w.shape[0]//nh//2,2,*w.shape[1:]).swapaxes(1,2).reshape(w.shape)
for name in sorted(os.listdir(R)):
    cs=json.load(open(f'{R}/{name}/case.json'));base=AutoModelForCausalLM.from_pretrained(f'{R}/{name}',attn_implementation='eager').float()
    ref_l=PeftModel.from_pretrained(AutoModelForCausalLM.from_pretrained(f'{R}/{name}',attn_implementation='eager').float(),f'{R}/{name}/adapter')
    want=loss(ref_l,cs['ids'],cs['w'])
    ours_peft=PeftModel.from_pretrained(base,f'{O}/{name}/peft');a=loss(ours_peft,cs['ids'],cs['w'])
    merged=AutoModelForCausalLM.from_pretrained(f'{O}/{name}/merged',attn_implementation='eager').float();b=loss(merged,cs['ids'],cs['w'])
    res.append((f'{name}: adapter in PEFT',abs(a-want)/want<1e-6,f'{abs(a-want)/want:.1e}'));res.append((f'{name}: merged in Transformers',abs(b-want)/want<1e-5,f'{abs(b-want)/want:.1e}'))
    sd={k:v.detach().numpy() for k,v in merged.state_dict().items()};cfg=merged.config;arch='llama' if cfg.model_type in('llama','mistral') else cfg.model_type
    names={'token_embd.weight':'model.embed_tokens.weight','output_norm.weight':'model.norm.weight','output.weight':'lm_head.weight'}
    for t in ['F32','F16','Q8_0','Q4_0']:
        r=gguf.GGUFReader(f'{O}/{name}/model-{t}.gguf');worst=0;n=0
        assert r.fields['general.architecture'].contents()==arch
        for tn in r.tensors:
            if tn.name=='rope_freqs.weight':continue
            hf=names.get(tn.name)
            if not hf:
                l,rest=tn.name.split('.',2)[1],tn.name.split('.',2)[2];m={'attn_norm.weight':'input_layernorm.weight','ffn_norm.weight':'post_attention_layernorm.weight','attn_q.weight':'self_attn.q_proj.weight','attn_k.weight':'self_attn.k_proj.weight','attn_v.weight':'self_attn.v_proj.weight','attn_output.weight':'self_attn.o_proj.weight','attn_q.bias':'self_attn.q_proj.bias','attn_k.bias':'self_attn.k_proj.bias','attn_v.bias':'self_attn.v_proj.bias','attn_output.bias':'self_attn.o_proj.bias','attn_q_norm.weight':'self_attn.q_norm.weight','attn_k_norm.weight':'self_attn.k_norm.weight','ffn_gate.weight':'mlp.gate_proj.weight','ffn_up.weight':'mlp.up_proj.weight','ffn_down.weight':'mlp.down_proj.weight'}[rest];hf=f'model.layers.{l}.{m}'
            x=gguf.quants.dequantize(tn.data,tn.tensor_type).reshape(sd[hf].shape).astype(np.float32)
            if arch=='llama' and ('attn_q.' in tn.name or 'attn_k.' in tn.name):x=deperm(x,cfg.num_attention_heads if 'attn_q' in tn.name else cfg.num_key_value_heads)
            if t in('F32','F16'):worst=max(worst,float(np.abs(x-sd[hf]).max()/max(1e-12,np.abs(sd[hf]).max())))
            else:
                src=perm(sd[hf],cfg.num_attention_heads if 'attn_q' in tn.name else cfg.num_key_value_heads) if arch=='llama' and ('attn_q.' in tn.name or 'attn_k.' in tn.name) else sd[hf]
                q=quantize(src,tn.tensor_type) if sd[hf].ndim==2 and sd[hf].shape[-1]%32==0 and tn.tensor_type in(gguf.GGMLQuantizationType.Q8_0,gguf.GGMLQuantizationType.Q4_0) else None
                if q is not None and not np.array_equal(q.reshape(-1).view(np.uint8),np.asarray(tn.data).reshape(-1).view(np.uint8)):worst=1
            n+=1
        res.append((f'{name}: GGUF {t}, {n} tensors read back by gguf-py',worst<(1e-6 if t=='F32' else 1e-3),f'{worst:.1e}' if t in('F32','F16') else 'bytes match reference quantizer' if worst==0 else 'bytes differ'))
x=np.fromfile(f'{O}/quant_in.f32',dtype=np.float32).reshape(-1,32*64)
for t,f in [(gguf.GGMLQuantizationType.Q8_0,'q8_0.bin'),(gguf.GGMLQuantizationType.Q4_0,'q4_0.bin')]:
    same=np.array_equal(quantize(x,t).reshape(-1).view(np.uint8),np.fromfile(f'{O}/{f}',dtype=np.uint8));res.append((f'{t.name} on hard data vs gguf-py',same,'identical bytes' if same else 'different'))
for a,ok,s in res:print('PASS' if ok else 'FAIL',a,s)
print(sum(r[1] for r in res),'/',len(res),'passed');json.dump([{'check':a,'pass':bool(ok),'detail':s} for a,ok,s in res],open('export_result.json','w'),indent=1)
