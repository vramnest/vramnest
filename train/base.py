"""Trains Nest, the small model that ships with Vramnest, from scratch. Public story text, PyTorch, CPU.
usage: base.py minutes"""
import sys,time,math,json,os,re,random,numpy as np,torch
from tokenizers import Tokenizer,models,pre_tokenizers,decoders,trainers
from transformers import LlamaConfig,LlamaForCausalLM
here=os.path.dirname(os.path.abspath(__file__));D=here+'/data/';OUT=here+'/../site/models/nest';os.makedirs(OUT,exist_ok=True)
mins=float(sys.argv[1]);torch.set_num_threads(4);torch.manual_seed(7);random.seed(7)
def docs():
    a=[]
    for f in ['TinyStories-valid.txt','TinyStoriesV2-GPT4-valid.txt']:
        a+=[re.sub(r'\s*\n\s*','\n',x.strip()) for x in open(D+f,encoding='utf8').read().split('<|endoftext|>')]
    a=[x for x in a if len(x)>80 and 'â' not in x];random.shuffle(a);return a
if not os.path.exists(D+'ids.npy'):
    ds=docs();t=Tokenizer(models.BPE());t.pre_tokenizer=pre_tokenizers.ByteLevel(add_prefix_space=False);t.decoder=decoders.ByteLevel()
    t.train_from_iterator(ds,trainers.BpeTrainer(vocab_size=4096,special_tokens=['<|endoftext|>'],initial_alphabet=pre_tokenizers.ByteLevel.alphabet(),show_progress=False))
    t.save(OUT+'/tokenizer.json');ids=[]
    for i in range(0,len(ds),2000):
        for e in t.encode_batch(ds[i:i+2000]):ids+=[0]+e.ids
    np.save(D+'ids.npy',np.array(ids,dtype=np.uint16));print('docs',len(ds),'tokens',len(ids),flush=True)
ids=np.load(D+'ids.npy',mmap_mode='r');n=len(ids);cut=int(n*.99)
cfg=LlamaConfig(vocab_size=4096,hidden_size=192,intermediate_size=480,num_hidden_layers=5,num_attention_heads=6,num_key_value_heads=2,max_position_embeddings=512,rms_norm_eps=1e-5,rope_theta=10000.,tie_word_embeddings=True,bos_token_id=0,eos_token_id=0)
cfg._attn_implementation='sdpa';m=LlamaForCausalLM(cfg);print('params',sum(p.numel() for p in m.parameters()),flush=True)
dec=[p for p in m.parameters() if p.dim()>1];nod=[p for p in m.parameters() if p.dim()==1]
o=torch.optim.AdamW([{'params':dec,'weight_decay':.05},{'params':nod,'weight_decay':0}],lr=3e-3,betas=(.9,.95));B,T=16,192
def get(lo,hi,b=B,g=random):
    s=[g.randrange(lo,hi-T-1) for _ in range(b)];x=torch.from_numpy(np.stack([ids[i:i+T+1] for i in s]).astype(np.int64));return x[:,:-1],x[:,1:]
def loss(x,y):return torch.nn.functional.cross_entropy(m(x,use_cache=False).logits.reshape(-1,4096),y.reshape(-1))
@torch.no_grad()
def ev():
    g=random.Random(1);return sum(loss(*get(cut,n,g=g)).item() for _ in range(6))/6
CK=here+'/base-ckpt.pt';t0=time.time();step=0;log=[];spent=0
if os.path.exists(CK):
    k=torch.load(CK,weights_only=False);m.load_state_dict(k['m']);o.load_state_dict(k['o']);step=k['step'];log=k['log'];spent=k['spent'];random.setstate(k['rnd']);print('resumed at',step,flush=True)
t0=time.time()-spent
while (f:=(time.time()-t0)/(mins*60))<1:
    lr=3e-3*min(1,(step+1)/100)*(.05+.95*.5*(1+math.cos(math.pi*f)))
    for q in o.param_groups:q['lr']=lr
    l=loss(*get(0,cut));o.zero_grad();l.backward();torch.nn.utils.clip_grad_norm_(m.parameters(),1.);o.step();step+=1
    if step%200==0 or step==20:
        e=ev();log.append([step,round(e,4)]);print(step,round(l.item(),3),'held',round(e,3),int(time.time()-t0),'s',flush=True)
        torch.save({'m':m.state_dict(),'o':o.state_dict(),'step':step,'log':log,'spent':time.time()-t0,'rnd':random.getstate()},CK)
        if step%1000==0:m.half().save_pretrained(OUT);m.float()
e=ev();m.half().save_pretrained(OUT);json.dump({'params':sum(p.numel() for p in m.parameters()),'steps':step,'tokens_seen':step*B*T,'held_out':round(e,4),'minutes':mins,'log':log,'data':'TinyStories validation files'},open(here+'/base-log.json','w'));print('done',step,e)
