export default function OracleVisual(){
 return <div className="ro-visual">
  <div className="ro-visual-top"><span><i/> ORACLE / 001</span><span>ILLUSTRATIVE PREVIEW</span></div>
  <svg className="ro-oracle-art" viewBox="0 0 480 380" fill="none" aria-hidden="true">
   <defs>
    <linearGradient id="ro-feather" x1="85" y1="30" x2="355" y2="330" gradientUnits="userSpaceOnUse"><stop stopColor="#f6f1ff"/><stop offset=".32" stopColor="#a78bfa"/><stop offset=".72" stopColor="#5c40b9"/><stop offset="1" stopColor="#18152b"/></linearGradient>
    <linearGradient id="ro-core" x1="160" y1="50" x2="310" y2="260" gradientUnits="userSpaceOnUse"><stop stopColor="#f9f6ff"/><stop offset=".45" stopColor="#a7a0ef"/><stop offset="1" stopColor="#282149"/></linearGradient>
    <radialGradient id="ro-halo"><stop stopColor="#b8a2ff" stopOpacity=".28"/><stop offset="1" stopColor="#8154ff" stopOpacity="0"/></radialGradient>
   </defs>
   <circle cx="240" cy="176" r="176" fill="url(#ro-halo)"/>
   <g stroke="#aa91f5" strokeOpacity=".22"><circle cx="240" cy="176" r="154"/><circle cx="240" cy="176" r="126" strokeDasharray="3 7"/><circle cx="240" cy="176" r="97"/><path d="M42 176H438M240 14V344M92 28L388 324M388 28L92 324" strokeDasharray="2 9"/></g>
   <g className="ro-orbit"><circle cx="240" cy="176" r="154" stroke="#d0c1ff" strokeOpacity=".7" strokeDasharray="48 920"/><circle cx="240" cy="22" r="3" fill="#e0d5ff"/><circle cx="240" cy="330" r="2" fill="#9bf0de"/></g>
   <g className="ro-bird">
    <path d="M236 163C183 80 99 42 27 48L91 92 43 82 120 140 68 124 151 193 110 180 192 244 215 202Z" fill="url(#ro-feather)" stroke="#d3c4ff" strokeOpacity=".52"/>
    <path d="M228 172 91 92 174 183 120 140 198 220 192 244Z" fill="#100e23" fillOpacity=".65"/>
    <path d="M248 163C301 80 385 42 457 48L393 92 441 82 364 140 416 124 333 193 374 180 292 244 269 202Z" fill="url(#ro-feather)" stroke="#d3c4ff" strokeOpacity=".52"/>
    <path d="M256 172 393 92 310 183 364 140 286 220 292 244Z" fill="#100e23" fillOpacity=".65"/>
    <path d="M220 146 239 112 267 105 296 122 268 131 252 155 269 199 252 263 240 303 225 258 207 199Z" fill="url(#ro-core)" stroke="#eee8ff" strokeOpacity=".7"/>
    <path d="M239 112 253 120 267 105 296 122 268 131 249 136Z" fill="#d8cbff"/>
    <circle cx="266" cy="119" r="3" fill="#adffe9"/>
    <path d="M224 250 240 303 256 250 240 270Z" fill="#d5c7ff"/>
   </g>
   <g fill="#e0d5ff"><circle cx="86" cy="176" r="3"/><circle cx="394" cy="176" r="3"/><path d="M45 60h14M52 53v14M420 292h14M427 285v14" stroke="#d9caff"/></g>
  </svg>
  <div className="ro-agreement"><div className="ro-agreement-head"><span className="ro-mini-mark">R</span><div><b>Phantom Nest × Raven Syndicate</b><small>Example agreement / not a live offer</small></div><span className="ro-status">REVIEW</span></div><div className="ro-allocation-line"><span>24 GTD</span><span>18 FCFS</span><strong>42 spots</strong></div><div className="ro-meter"><i/><i/></div><div className="ro-agreement-foot"><span>Founder approval required</span><span>00 distributed</span></div></div>
 </div>;
}
