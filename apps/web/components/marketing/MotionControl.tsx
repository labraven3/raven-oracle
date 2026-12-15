/** Native, keyboard-accessible motion control; CSS handles all motion states. */
export default function MotionControl(){
 return <label className="ro-motion-control"><input type="checkbox" className="ro-motion-pause"/><span className="ro-motion-switch" aria-hidden="true"/><span>Pause motion</span></label>;
}
