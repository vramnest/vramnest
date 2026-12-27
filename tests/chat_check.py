"""Renders conversations with Transformers' apply_chat_template for four families (with and without
tools and the generation prompt) and records which characters are the assistant's replies.
chat.test.js renders the same with the Vramnest engine and compares."""
# Llama templates print today's date unless date_string is given: fix it so the record stays valid.
DATE="26 Jul 2024"
import json,os
from transformers import AutoTokenizer
tools=[{"type":"function","function":{"name":"holder_map","description":"Concentration of holders","parameters":{"type":"object","properties":{"top":{"type":"integer"}},"required":[]}}}]
convs=[[{"role":"user","content":"Hi there"}],
 [{"role":"system","content":"You are terse."},{"role":"user","content":"What is 2+2?"},{"role":"assistant","content":"4"},{"role":"user","content":"And 3+3?"},{"role":"assistant","content":"6"}],
 [{"role":"user","content":"Explain LoRA in one line."},{"role":"assistant","content":"Two thin matrices learn beside a frozen layer."}]]
out={}
for d in sorted(os.listdir('models')):
    t=AutoTokenizer.from_pretrained(f'models/{d}');rows=[]
    for c in convs:
        for tl in [None,tools]:
            for gp in [False,True]:
                if gp and c[-1]['role']=='assistant':continue
                try:s=t.apply_chat_template(c,tools=tl,add_generation_prompt=gp,tokenize=False,date_string=DATE)
                except Exception as e:s='ERROR '+str(e)[:80]
                rows.append({'messages':c,'tools':tl,'gp':gp,'text':s})
    out[d]={'rows':rows,'special':{k:(getattr(t,k) or '') for k in ['bos_token','eos_token','pad_token','unk_token']}}
json.dump(out,open('chat_ref.json','w',encoding='utf8'),ensure_ascii=False);print({k:len(v['rows']) for k,v in out.items()})
