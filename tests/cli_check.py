"""Takes what the Vramnest command line made (a LoRA adapter trained on cli/faq.jsonl, and a Q8_0 GGUF with it
merged) and asks the same question through Hugging Face PEFT and through Transformers' GGUF loader."""
import json,torch,warnings;warnings.filterwarnings('ignore')
from transformers import AutoTokenizer,AutoModelForCausalLM
from peft import PeftModel
t=AutoTokenizer.from_pretrained('real/smol');q='Where does my data go?';want='Nowhere. Vramnest runs on your computer and sends nothing out.'
ids=t.apply_chat_template([{'role':'user','content':q}],add_generation_prompt=True,return_tensors='pt',return_dict=True)['input_ids']
def ask(m):
    with torch.no_grad():g=m.generate(ids,max_new_tokens=30,do_sample=False)[0,ids.shape[1]:]
    return t.decode(g,skip_special_tokens=True).strip()
res={}
base=AutoModelForCausalLM.from_pretrained('real/smol',dtype=torch.float32);res['base model']=ask(base)
res['PEFT with our adapter']=ask(PeftModel.from_pretrained(base,'cli/peft1'))
res['Transformers GGUF loader, our Q8_0 file']=ask(AutoModelForCausalLM.from_pretrained('cli',gguf_file='tuned-q8.gguf',dtype=torch.float32))
for k,v in res.items():print(('PASS ' if v==want else ('---- ' if k=='base model' else 'FAIL '))+k+': '+v[:90])
json.dump({'question':q,'expected':want,'answers':res},open('cli_result.json','w'),indent=1)
