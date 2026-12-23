// Face / ear markings of the repo mascot (public/js/mascots.js, panda), without eyes, nose and mouth.
import {createRequire} from 'module';const require=createRequire(import.meta.url);const {chromium}=require('playwright');
const out=process.argv[2];const c='#DE6B2A',d='#B34A12',k='#5A2A10',C='#FFF3DC';
const both=s=>s+`<g transform="matrix(-1 0 0 1 120 0)">${s}</g>`;
const face=`<rect width="120" height="120" fill="${c}"/>`+both(`<path d="M8 44L22 51L10 60L27 61C33 68 40 72 48 74L60 82L20 82L4 60Z" fill="${C}"/><path d="M15.5 46L22 51L18.5 58.5L27 61C33 68 40 72 48 74C49 66 44 60 37 57C31 54 25 51 23 44Z" fill="${C}"/><path d="M37 26Q45 20 50 26Q45 30 37 26Z" fill="${C}" stroke="${C}" stroke-width="3" stroke-linejoin="round"/>`)+`<ellipse cx="60" cy="63" rx="17" ry="12" fill="${C}"/><rect x="46" y="66" width="28" height="9" fill="${C}"/>`+both(`<ellipse cx="29" cy="59" rx="5.5" ry="4" fill="#F6B79B"/>`)+`<path d="M20 78Q60 90 100 78V120H20Z" fill="${d}"/>`;
const ear=`<rect width="120" height="120" fill="${d}"/><circle cx="29.5" cy="21.5" r="11" fill="${C}"/><circle cx="31.5" cy="25" r="7" fill="${k}"/>`;
const b=await chromium.launch();const p=await b.newPage({viewport:{width:1200,height:1200}});
for(const [n,s] of [['face',face],['ear',ear]]){await p.setContent(`<style>body{margin:0}</style><svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" width="1200" height="1200">${s}</svg>`);await p.screenshot({path:`${out}/${n}.png`});}
await b.close();
