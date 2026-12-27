"""Compares the Vramnest tokenizer with Hugging Face tokenizers on hard texts, for four model families.
Writes tok_ref.json; tokenizer.test.js reads it."""
import json,os
from tokenizers import Tokenizer
T=["Hello world! It's 2026.","naïve café — déjà vu, Ångström, ﬁ ligature","日本語のテキストと中文混合 한국어","emoji 🙂👩‍👩‍👧‍👦🏳️‍🌈 and ZWJ","   leading spaces\tand\ttabs\n\n\nnew lines  ","numbers 1234567890 3.14159 1,000,000 ٣٤٥","<|im_start|>user\nhi<|im_end|> <|endoftext|> inline specials","combining e\u0301 and A\u030a, NFC vs NFD","code: def f(x):\n    return x**2  # comment","URL https://example.com/a?b=c&d=e#f @user #tag","'s 't 're 've 'm 'll 'd DON'T I'M","mixed\r\nline\rendings and \u00a0nbsp\u2009thin"]
out={}
for d in sorted(os.listdir('models')):
    t=Tokenizer.from_file(f'models/{d}/tokenizer.json');out[d]=[{'text':s,'ids':t.encode(s,add_special_tokens=False).ids,'decoded':t.decode(t.encode(s,add_special_tokens=False).ids,skip_special_tokens=False)} for s in T]
json.dump(out,open('tok_ref.json','w',encoding='utf8'),ensure_ascii=False);print('families',len(out),'texts',len(T))
