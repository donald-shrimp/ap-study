import {esc} from '../utils.js';
import {questionTextHTML} from './question-text.js';

export function caseBodyHTML(c,baseURL,referenceTargets={}, {inlineZoom=false}={}){
 let body=c.body,html='';
 for(const f of c.bodyFigures||[]){
  const pos=body.indexOf(f.anchor);if(pos<0)continue;
  const src=esc(new URL(f.image,baseURL));
  const image=`<img src="${src}" alt="${esc(f.alt)}" loading="lazy">`;
  const control=inlineZoom
   ?`<button type="button" class="source-image-button image-zoom-target" data-action="written-visual" aria-label="図を拡大する">${image}</button>`
   :`<a href="${src}" target="_blank" rel="noopener" aria-label="図を拡大する">${image}</a>`;
  html+=questionTextHTML(body.slice(0,pos))+`<figure class="question-figure">${control}<figcaption>${esc(f.caption)}</figcaption></figure>`;
  body=body.slice(pos+f.anchor.length);
 }
 return addBodyReferences(html+questionTextHTML(body),c.bodyRefs,referenceTargets,{inlineZoom});
}

// Reference markers belong to rendered text or figure elements, never attributes.
export function addBodyReferences(html,refs={},referenceTargets={}, {inlineZoom=false}={}){
 const template=document.createElement('template');template.innerHTML=html;
 const root=template.content;
 const mark=(element,id,kind='text')=>{
  if(!element.id){element.id=id;element.tabIndex=-1;element.dataset.bodyRefKind=kind;}
  else if(element.id!==id){const alias=document.createElement('span');alias.id=id;alias.tabIndex=-1;alias.dataset.bodyRefKind=kind;alias.style.display='block';element.prepend(alias);}
 };
 for(const [key,ref] of Object.entries(refs||{})){
  if(Object.hasOwn(referenceTargets||{},key))continue;
  const text=ref.text||ref.anchor;if(typeof text!=='string'||!text)continue;
  const id='written-ref-'+key;
  const figure=[...root.querySelectorAll('figure')].find(f=>f.querySelector('figcaption')?.textContent.trim()===text.trim());
  if(figure){mark(figure,id,'figure');continue;}
  const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node,found=false;
  while((node=walker.nextNode())){
   if(node.parentElement?.closest('script,style,annotation,.katex-mathml'))continue;
   const offset=node.data.indexOf(text);if(offset<0)continue;
   const figure=node.parentElement?.closest('figcaption')?.closest('figure');
   if(figure)mark(figure,id,'figure');
   else {const target=node.splitText(offset);target.splitText(text.length);const span=document.createElement('span');span.id=id;span.tabIndex=-1;span.dataset.bodyRefKind='text';target.replaceWith(span);span.append(target);}
   found=true;break;
  }
  if(!found){
   // Inline emphasis may split a phrase over multiple text nodes. Mark the
   // smallest containing text block without flattening its formatting.
   const block=[...root.querySelectorAll('p,li,td,th,caption,figcaption')].filter(e=>e.textContent.includes(text)).sort((a,b)=>a.textContent.length-b.textContent.length)[0];
   if(block){const figure=block.closest('figcaption')?.closest('figure');mark(figure||block,id,figure?'figure':'text');}
  }
 }
 // Image references are explicit catalog metadata, never a guess based on a
 // missing text match. Reviewed material and image attributes remain intact.
 const targets=new Map([...root.querySelectorAll('[id]')].map(e=>[e.id,e]));
 for(const [source,target] of Object.entries(referenceTargets||{})){
  if(!refs?.[source]||!refs?.[target]||targets.has('written-ref-'+source))continue;
  const figure=targets.get('written-ref-'+target);
  if(figure?.tagName==='FIGURE')mark(figure,'written-ref-'+source,'figure');
 }
 if(inlineZoom)for(const table of root.querySelectorAll('.question-table-scroll')){
  const button=document.createElement('button');
  button.type='button';
  button.className='button quiet';
  button.dataset.action='written-visual';
  button.textContent='表を拡大';
  table.before(button);
 }
 return template.innerHTML;
}
