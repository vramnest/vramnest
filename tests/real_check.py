"""A real model end to end: SmolLM2-135M-Instruct, greedy, with its chat template, in Transformers."""
import json,torch,warnings;warnings.filterwarnings('ignore')
from transformers import AutoTokenizer,AutoModelForCausalLM
t=AutoTokenizer.from_pretrained('real/smol');m=AutoModelForCausalLM.from_pretrained('real/smol',dtype=torch.float32,attn_implementation='eager')
out=[]
for q in ['What is the capital of France?','Write a haiku about a graphics card.']:
    ids=t.apply_chat_template([{'role':'user','content':q}],add_generation_prompt=True,return_tensors='pt',return_dict=True)['input_ids']
    with torch.no_grad():g=m.generate(ids,max_new_tokens=40,do_sample=False)[0,ids.shape[1]:].tolist()
    out.append({'q':q,'prompt':ids[0].tolist(),'gen':g,'text':t.decode(g,skip_special_tokens=True)})
json.dump(out,open('real/gen_ref.json','w'));[print(o['text'][:120].replace('\n',' | ')) for o in out]
