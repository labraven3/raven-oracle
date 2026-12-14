export default function OracleVisual(){
 return <div className="ro-visual">
  <div className="ro-visual-top"><span><i/> ORACLE / 001</span><span>ILLUSTRATIVE PREVIEW</span></div>
  <svg className="ro-oracle-art" viewBox="0 0 480 380" fill="none" aria-hidden="true">
   <defs>
    <linearGradient id="ro-feather" x1="85" y1="30" x2="355" y2="330" gradientUnits="userSpaceOnUse"><stop stopColor="#fafafa"/><stop offset=".32" stopColor="#c8fa3c"/><stop offset=".72" stopColor="#718d20"/><stop offset="1" stopColor="#1c2111"/></linearGradient>
    <linearGradient id="ro-core" x1="160" y1="50" x2="310" y2="260" gradientUnits="userSpaceOnUse"><stop stopColor="#ffffff"/><stop offset=".45" stopColor="#a2ad90"/><stop offset="1" stopColor="#1a2114"/></linearGradient>
    <radialGradient id="ro-halo"><stop stopColor="#c8fa3c" stopOpacity=".28"/><stop offset="1" stopColor="#92bf00" stopOpacity="0"/></radialGradient>
   </defs>
   <circle className="ro-energy-halo" cx="240" cy="176" r="176" fill="url(#ro-halo)"/>
   <g stroke="#7f9253" strokeOpacity=".22"><circle cx="240" cy="176" r="154"/><circle cx="240" cy="176" r="126" strokeDasharray="3 7"/><circle cx="240" cy="176" r="97"/><path d="M42 176H438M240 14V344M92 28L388 324M388 28L92 324" strokeDasharray="2 9"/></g>
   <g className="ro-orbit"><circle cx="240" cy="176" r="154" stroke="#c8fa3c" strokeOpacity=".7" strokeDasharray="48 920"/><circle cx="240" cy="22" r="3" fill="#edf6da"/><circle cx="240" cy="330" r="2" fill="#c8fa3c"/></g>
   <g className="ro-counter-orbit" stroke="#c8fa3c" fill="none"><circle cx="240" cy="176" r="126" strokeOpacity=".48" strokeDasharray="24 768"/><path d="M240 50l-4 8h8Z" fill="#c8fa3c" stroke="none"/><circle cx="240" cy="302" r="3" fill="#c8fa3c"/></g>
   <g className="ro-scan-beam"><path d="M240 176 92 134 97 119Z" fill="#c8fa3c" opacity=".10"/><path d="M240 176 95 127" stroke="#c8fa3c" strokeOpacity=".36"/></g>
   <g className="ro-signal-pulses" fill="none" stroke="#c8fa3c"><circle cx="240" cy="176" r="91"/><circle cx="240" cy="176" r="91" className="ro-pulse-delay"/></g>
   <g className="ro-bird">
    <g className="ro-wing ro-wing-left"><path d="M236 163C183 80 99 42 27 48L91 92 43 82 120 140 68 124 151 193 110 180 192 244 215 202Z" fill="url(#ro-feather)" stroke="#e4e8dd" strokeOpacity=".52"/>
    <path d="M228 172 91 92 174 183 120 140 198 220 192 244Z" fill="#121611" fillOpacity=".65"/><path d="M38 52 215 202M74 85 188 180M65 128 199 220M117 183 192 244" stroke="#f1f5e7" strokeOpacity=".42" strokeWidth=".8"/></g>
    <g className="ro-wing ro-wing-right"><path d="M248 163C301 80 385 42 457 48L393 92 441 82 364 140 416 124 333 193 374 180 292 244 269 202Z" fill="url(#ro-feather)" stroke="#e4e8dd" strokeOpacity=".52"/>
    <path d="M256 172 393 92 310 183 364 140 286 220 292 244Z" fill="#121611" fillOpacity=".65"/><path d="M446 52 269 202M410 85 296 180M419 128 285 220M367 183 292 244" stroke="#f1f5e7" strokeOpacity=".42" strokeWidth=".8"/></g>
    <path d="M220 146 239 112 267 105 296 122 268 131 252 155 269 199 252 263 240 303 225 258 207 199Z" fill="url(#ro-core)" stroke="#eeeeee" strokeOpacity=".7"/>
    <path d="M239 112 253 120 267 105 296 122 268 131 249 136Z" fill="#e9f3d1"/>
    <circle className="ro-oracle-eye" cx="266" cy="119" r="3" fill="#c8fa3c"/>
    <path d="M224 250 240 303 256 250 240 270Z" fill="#d0dfb1"/><g stroke="#f1f5e7" strokeOpacity=".42" strokeWidth=".8"><path d="M220 146 241 179 252 155M207 199 241 179 269 199M225 258 241 179 252 263"/></g>
   </g>
   <g className="ro-signal-nodes" fill="#c8fa3c">{[[52,53],[120,24],[420,80],[367,310],[74,267],[240,349]].map(([x,y],i)=><circle key={i} cx={x} cy={y} r={i%2?1.4:2.2} className={i%2?"ro-node-alt":"ro-node"}/>)}</g>
   <g fill="#edf6da"><circle cx="86" cy="176" r="3"/><circle cx="394" cy="176" r="3"/><path d="M45 60h14M52 53v14M420 292h14M427 285v14" stroke="#c8fa3c"/></g>
  </svg>
  <div className="ro-agreement"><div className="ro-agreement-head"><span className="ro-mini-mark">R</span><div><b>Phantom Nest × Raven Syndicate</b><small>Example agreement / not a live offer</small></div><span className="ro-status">REVIEW</span></div><div className="ro-allocation-line"><span>24 GTD</span><span>18 FCFS</span><strong>42 spots</strong></div><div className="ro-meter"><i/><i/></div><div className="ro-agreement-foot"><span>Founder approval required</span><span>00 distributed</span></div></div>
 </div>;
}
