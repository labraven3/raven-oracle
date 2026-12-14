const paths=[
 "M30 75 65 42 103 70 140 35 177 76 140 114 103 87 65 116Z M65 42v74M140 35v79",
 "M105 23 170 48 160 106 105 139 50 106 40 48Z M105 43 145 59 139 93 105 114 71 93 65 59Z M87 80l13 13 26-29",
 "M105 26a27 27 0 1 0 0 54 27 27 0 1 0 0-54 M55 132c0-55 100-55 100 0 M42 45l-15 15 15 15M168 45l15 15-15 15",
 "M31 88h29l20-36 29 69 23-52 19 19h28 M105 20v16M105 140v16",
 "M105 22 122 62 165 80 122 98 105 138 88 98 45 80 88 62Z M105 48v64M73 80h64",
 "M105 24 169 55v54l-64 31-64-31V55Z M41 55l64 31 64-31M105 86v54 M75 40l64 31v54"
];
export default function SignalArt({index}:{index:number}){
 return <div className="ro-signal-art" aria-hidden="true"><span className="ro-art-index">0{index+1} / RAVEN SYSTEM</span><svg viewBox="0 0 210 160" fill="none"><g stroke="currentColor" strokeOpacity=".18"><circle cx="105" cy="80" r="68"/><circle cx="105" cy="80" r="54" strokeDasharray="2 5"/><path d="M10 80h190M105 5v150"/></g><path className="ro-art-path" pathLength="1" d={paths[index%paths.length]} stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round"/><circle cx="105" cy="80" r="3" fill="currentColor"/></svg><span className="ro-art-coordinate">SYS / 0{index+1}</span></div>;
}
