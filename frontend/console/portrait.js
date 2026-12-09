/* Shared Structs art and layer validation; Console owns the frame geometry. */
(function(){
 'use strict';
 window.ConsolePortrait=(node,attrs)=>{
  const frame=node('span',null,'console-portrait');frame.setAttribute('aria-hidden','true');
  if(!window.StructsPfp)return frame;
  const makeImg=()=>{const img=document.createElement('img');img.loading='lazy';img.decoding='async';img.onerror=()=>{frame.replaceChildren();frame.classList.add('portrait-unavailable');};return img;};
  window.StructsPfp.fillPortrait(frame,typeof attrs==='string'?attrs:attrs?JSON.stringify(attrs):null,makeImg,'../');return frame;
 };
})();
