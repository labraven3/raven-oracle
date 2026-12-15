type RavenLogoProps={className?:string;showWordmark?:boolean;compact?:boolean};
export default function RavenLogo({className="",showWordmark=true,compact=false}:RavenLogoProps){
 return <span data-raven-canonical="true" className={`ui-wordmark ${compact?"ui-wordmark-compact":""} ${className}`} aria-label="Raven Oracle"><span className="ui-wordmark-mark" aria-hidden="true">R<span>.</span></span>{showWordmark&&<span className="ui-wordmark-name" aria-hidden="true">Raven <em>Oracle</em></span>}</span>;
}
