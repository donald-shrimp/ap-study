// Only omit known operational prompts. Keep the original question and its
// polarity (e.g. 最も不適切) on the answer pane, including on small screens.
const operationalInstructions=new Set([
 '公式問題の条件に従い、各回答欄を埋める。',
 '原本の計算指示と指定単位を守り、数値を回答する。',
 '原本にある指定単位・端数処理・数値表を参照して計算する。',
 '原本の4択から1つ選ぶ。',
 '原本から4択の正答番号を1つ選択する。',
 '各記述について適切か不適切かを判定する。',
 '各記述の正誤（○・×）を回答欄ごとに判定する。',
 '（ア）～（エ）の各行為が適切か、回答欄ごとに○または×を選ぶ。',
 '（ア）配当性向と（イ）ＰＢＲをそれぞれ数値で入力する。',
 '語群の番号を（ア）〜（ウ）それぞれの欄で選択する。',
 '計算結果の数字のみを％単位で入力する。'
]);

export function writtenHeading(material,metadata){
 const {packLabel,number}=metadata;
 const session=[packLabel,number&&'問'+number].filter(Boolean).join(' · ');
 const generic=packLabel&&number&&material.title.endsWith('問'+number)&&
  /^\d{4}年(?:\d+月(?:\d+日)?)?(?:公表)? (?:FP2級・日本FP協会|2級)?実技[ ・]問\d+$/.test(material.title);
 return generic?{title:session,session:''}:{title:material.title,session};
}

export function writtenPrompt(material,item){
 const {fields}=item;
 const hasBody=Boolean(material.body?.trim());
 const question=item.prompt.replace(/\r?\n\r?\n図で回答する箇所は，線・矢印の向きと多重度，属性の下線を言葉でも説明し，原本及び公式例と照合して自己評価してください。$/,'');
 const prompt=hasBody&&question.trim()?question:item.prompt;
 const heading=material.items.length>1?item.label:'回答';
 if(material.items.length!==1||!hasBody)return {heading,prompt};
 const field=fields.length===1?fields[0]:null;
 const unit=field?.numeric?.unit;
 if(!operationalInstructions.has(prompt)&&!(unit&&prompt===field.label+'を'+unit+'で答える。'))return {heading,prompt};
 // The number and unit are already next to the input. Retain what is being calculated.
 const target=unit&&!['回答',unit+'で回答'].includes(field.label)?field.label:'';
 return {heading:target||heading,prompt:''};
}
