"""Builds small random models in five layouts with Transformers and PEFT and records, for each one,
the loss, every gradient (full fine-tune and LoRA) and greedy generation. reference.test.js then runs
the Vramnest engine on the same files and compares number by number."""
import torch,json,os,shutil
from transformers import AutoConfig,AutoModelForCausalLM
from peft import LoraConfig,get_peft_model
from safetensors.torch import save_file
torch.manual_seed(0);OUT=os.path.join(os.path.dirname(__file__),'ref');shutil.rmtree(OUT,ignore_errors=True);os.makedirs(OUT)
base=dict(vocab_size=97,hidden_size=32,intermediate_size=48,num_hidden_layers=2,num_attention_heads=4,num_key_value_heads=2,max_position_embeddings=128,rms_norm_eps=1e-5,initializer_range=0.2)
cases={
 'llama-gqa-tied':dict(model_type='llama',tie_word_embeddings=True,rope_theta=10000.),
 'llama3-rope-bias-hd12':dict(model_type='llama',tie_word_embeddings=False,attention_bias=True,head_dim=12,rope_theta=500000.,rope_scaling=dict(rope_type='llama3',factor=8.,low_freq_factor=1.,high_freq_factor=4.,original_max_position_embeddings=16)),
 'qwen2-mqa':dict(model_type='qwen2',num_key_value_heads=1,tie_word_embeddings=True,rope_theta=1e6),
 'qwen3-qknorm':dict(model_type='qwen3',head_dim=16,tie_word_embeddings=False,rope_theta=1e6),
 'mistral':dict(model_type='mistral',tie_word_embeddings=False,sliding_window=None),
}
def wloss(m,ids,w):
    lg=m(input_ids=ids[None]).logits[0,:-1].float();ce=torch.nn.functional.cross_entropy(lg,ids[1:],reduction='none');return (ce*w).sum()/w.sum()
for name,extra in cases.items():
    d=os.path.join(OUT,name);os.makedirs(d)
    kw={**base,**extra};mt=kw.pop('model_type');cfg=AutoConfig.for_model(mt,**kw);cfg._attn_implementation='eager'
    m=AutoModelForCausalLM.from_config(cfg).float()
    with torch.no_grad():
        for n,p in m.named_parameters():
            if 'norm' in n:p.copy_(1+0.3*torch.randn_like(p))
            if n.endswith('bias'):p.copy_(0.2*torch.randn_like(p))
    m.save_pretrained(d,safe_serialization=True)
    ids=torch.randint(0,97,(29,));w=(torch.rand(28)>0.3).float()
    l=wloss(m,ids,w);l.backward()
    save_file({n:p.grad.contiguous() for n,p in m.named_parameters()},os.path.join(d,'grads.safetensors'))
    m.zero_grad()
    with torch.no_grad():gen=m.generate(ids[None,:9],max_new_tokens=14,do_sample=False,use_cache=True,pad_token_id=0)[0,9:].tolist()
    # LoRA on every projection, B made non-zero so both matrices get a gradient
    lc=LoraConfig(r=4,lora_alpha=8,target_modules=['q_proj','k_proj','v_proj','o_proj','gate_proj','up_proj','down_proj'],lora_dropout=0.0,task_type='CAUSAL_LM')
    pm=get_peft_model(m,lc)
    with torch.no_grad():
        for n,p in pm.named_parameters():
            if 'lora_B' in n:p.copy_(0.1*torch.randn_like(p))
    ll=wloss(pm,ids,w);ll.backward()
    save_file({n.replace('.default',''):p.grad.contiguous() for n,p in pm.named_parameters() if p.requires_grad},os.path.join(d,'lora_grads.safetensors'))
    pm.save_pretrained(os.path.join(d,'adapter'))
    with torch.no_grad():lgen=pm.generate(input_ids=ids[None,:9],max_new_tokens=14,do_sample=False,use_cache=True,pad_token_id=0)[0,9:].tolist()
    json.dump(dict(ids=ids.tolist(),w=w.tolist(),loss=l.item(),lora_loss=ll.item(),gen=gen,lora_gen=lgen),open(os.path.join(d,'case.json'),'w'))
    print(name,round(l.item(),5),round(ll.item(),5),gen[:6],lgen[:6])
print('torch',torch.__version__)
