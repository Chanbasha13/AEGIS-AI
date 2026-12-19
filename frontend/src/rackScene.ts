import {
  ACESFilmicToneMapping, Box3, Color, DirectionalLight, HemisphereLight, PCFSoftShadowMap,
  PerspectiveCamera, PMREMGenerator, PointLight, Raycaster, Scene, Vector2, Vector3, WebGLRenderer
} from 'three'
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js'
import {buildHall} from './hall'
import {cabinets,rack} from './equipment'
import type {Frame} from './topology'

export type View='aisle'|'orbit'|'inspect'|'walk'
export type CameraMove='left'|'right'|'in'|'out'|'reset'|'focus'|'orbit'|'aisle'|'walk'|'forward'|'back'
export type Renderer={update:(frame:Frame)=>void;move:(op:CameraMove)=>void;dispose:()=>void}
const clamp=(n:number,a:number,b:number)=>Math.min(b,Math.max(a,n))
const v=(x:number,y:number,z:number)=>new Vector3(x,y,z)
type Pose={eye:Vector3;aim:Vector3;fov:number}

export function mount(canvas:HTMLCanvasElement,quality:string,choose:(id:string)=>void,failed:()=>void,
                      initial:View,onMode:(mode:View)=>void,opening=false):Renderer{
  const low=quality==='low',high=quality==='high'
  const context=canvas.getContext('webgl2',{antialias:!low,alpha:false,powerPreference:'low-power'})
  if(!context)throw Error('WebGL 2 unavailable')
  const renderer=new WebGLRenderer({canvas,context,alpha:false})
  renderer.toneMapping=ACESFilmicToneMapping
  renderer.toneMappingExposure=1.08
  const scene=new Scene(),camera=new PerspectiveCamera(63,1,.035,68)
  scene.background=new Color('#222b30')
  const ambient=new HemisphereLight(0xf2f9ff,0x788a9d,.65)
  const key=new DirectionalLight(0xfff9ed,1.66)
  key.position.set(-2.1,8,3)
  scene.add(ambient,key)
  renderer.shadowMap.enabled=!low
  renderer.shadowMap.type=PCFSoftShadowMap
  renderer.shadowMap.autoUpdate=false
  key.castShadow=!low
  Object.assign(key.shadow.camera,{left:-7,right:7,top:7,bottom:-7,near:.4,far:26})
  key.shadow.camera.updateProjectionMatrix()
  key.shadow.mapSize.setScalar(high?2048:1024)
  key.shadow.normalBias=.012
  const worklight=new PointLight(0xfff8e6,2.2,4,2)
  scene.add(worklight)
  const lightRig=[-2.25,0,2.25].map(z=>{
    const light=new PointLight(0xf4faff,7.4,5.8,2)
    light.position.set(0,2.85,z);scene.add(light)
    return light
  })
  // A procedural environment supplies specular highlights without downloading an HDR pack.
  const environment=low?null:new RoomEnvironment()
  const pmrem=environment?new PMREMGenerator(renderer):null
  const target=environment&&pmrem?pmrem.fromScene(environment,.04,.1,50,{size:high?128:64}):null
  scene.environment=target?.texture||null
  scene.environmentIntensity=.43
  pmrem?.dispose()
  environment?.dispose()
  const reduced=()=>document.documentElement.dataset.motion==='reduce'||matchMedia('(prefers-reduced-motion:reduce)').matches
  let frame:Frame|undefined,request=0,mode=initial,disposed=false,cutaway:boolean|undefined
  let angle=.46,pitch=.61,scale=1,yaw=0,head=-.065
  const position=v(0,1.47,3.28)
  const model=buildHall(scene,quality,invalidate)
  const tag=canvas.parentElement!.querySelector<HTMLElement>('.locator')!
  let ratio=Math.min(devicePixelRatio,high?2:low?1:1.5),slow=0,lastTime=0
  // Include the projecting handles, smoked doors, back rails and top labels.
  const boxes=cabinets.map(c=>{
    const front=c.front+c.facing*.091,back=c.front-c.facing*1.249
    return {id:c.id,bounds:new Box3(v(Math.min(front,back),.09,c.z-.399),v(Math.max(front,back),2.115,c.z+.399))}
  })
  let pose:Pose|undefined,transition:{start:number;from:Pose;duration:number}|undefined
  function goal():Pose{
    const aspect=Math.max(.46,canvas.clientWidth/canvas.clientHeight)
    if(mode==='orbit'){
      const d=Math.max(11.9,13.6/aspect)/scale
      return {eye:v(Math.sin(angle)*Math.cos(pitch)*d,1.04+Math.sin(pitch)*d,Math.cos(angle)*Math.cos(pitch)*d),
        aim:v(0,1.04,0),fov:45}
    }
    if(mode==='inspect'&&frame){
      const c=rack(frame.selected)
      const d=clamp(1.68/scale,.47,1.68)
      return {eye:v(c.front+c.facing*d*Math.cos(angle),1.14+d*Math.sin(pitch),c.z-c.facing*Math.sin(angle)*d),
        // At full aisle width, widen the lens instead of crossing the opposite row.
        aim:v(c.front,1.10,c.z),fov:71/Math.min(1,scale)}
    }
    const forward=v(Math.sin(yaw)*Math.cos(head),Math.sin(head),-Math.cos(yaw)*Math.cos(head))
    return {eye:position.clone(),aim:position.clone().addScaledVector(forward,3.35),fov:63/scale}
  }
  function transitionTo(duration:number){
    transition=pose&&!reduced()&&duration?{start:performance.now(),from:pose,duration}:undefined
    invalidate()
  }
  function setView(next:View,animate=true){
    const last=mode
    mode=next;scale=1
    angle=mode==='orbit'?.46:.23;pitch=mode==='orbit'?.61:.035
    if(next==='aisle'||(next==='walk'&&last!=='aisle')){
      position.set(0,1.47,3.28);yaw=0;head=-.065
    }
    onMode(mode)
    canvas.dataset.camera=mode
    // Never fly through other rows when a new pick crosses a bank of cabinets.
    const jump=pose&&Math.abs(pose.eye.x-goal().eye.x)>1.84&&next!=='orbit'&&last!=='orbit'
    if(animate&&jump&&!reduced()){
      // Start a new shot from the same clear aisle when crossing a bank.
      const dest=goal()
      pose={...dest,eye:dest.eye.clone().add(v(0,.09,.44)),fov:dest.fov+6}
    }
    transitionTo(animate?540:0)
  }
  function invalidate(){
    if(!disposed&&!request)request=requestAnimationFrame(draw)
  }
  function draw(now:number){
    request=0
    if(disposed||!frame)return
    const w=canvas.clientWidth,h=canvas.clientHeight
    if(w===0||h===0)return
    // Bound the auto-mode drawing buffer on Retina and external displays.
    const density=quality==='auto'?Math.min(ratio,Math.sqrt(2_100_000/(w*h))):ratio
    if(canvas.width!==Math.floor(w*density)||canvas.height!==Math.floor(h*density)){
      renderer.setDrawingBufferSize(w,h,density)
    }
    const dest=goal()
    if(transition){
      const t=clamp((now-transition.start)/transition.duration,0,1)
      const mix=t*t*(3-2*t)
      const {eye,aim,fov}=transition.from
      // Move vertically into or out of an aisle before crossing the cabinets.
      const changingLevel=(eye.y>2.78)!==(dest.eye.y>2.78)
      const goingUp=dest.eye.y>eye.y
      const horizontal=changingLevel?(goingUp?mix**2:1-(1-mix)**2):mix
      const lift=changingLevel?(goingUp?1-(1-mix)**3:mix**3):mix
      const point=eye.clone().lerp(dest.eye,horizontal)
      point.y=eye.y+(dest.eye.y-eye.y)*lift
      pose={eye:point,aim:aim.clone().lerp(dest.aim,mix),fov:fov+(dest.fov-fov)*mix}
      if(t<1&&!reduced())invalidate()
      else{transition=undefined;pose=dest}
    }else pose=dest
    camera.fov=pose.fov
    camera.aspect=w/h
    camera.position.copy(pose.eye)
    camera.lookAt(pose.aim)
    camera.updateProjectionMatrix()
    const above=mode==='orbit'||camera.position.y>2.77||Math.abs(camera.position.z)>5.7||Math.abs(camera.position.x)>6.9
    if(cutaway!==above){
      cutaway=above;renderer.shadowMap.needsUpdate=true
      key.intensity=above?2.2:1.35
      lightRig.forEach(l=>l.visible=!above)
    }
    worklight.visible=mode==='inspect'&&!above
    worklight.position.copy(camera.position).add(v(0,.33,.22))
    model.update(frame,above,mode==='inspect')
    renderer.render(scene,camera)
    const c=rack(frame.selected)
    const p=v(c.x,2.68,c.z).project(camera)
    tag.hidden=!above||p.z>1||p.z< -1||Math.abs(p.x)>.98||Math.abs(p.y)>.99
    tag.style.left=clamp((p.x+1)*w/2,74,w-74)+'px'
    tag.style.top=Math.max(6,(1-p.y)*h/2-31)+'px'
    canvas.dataset.draws=String(renderer.info.render.calls)
    canvas.dataset.zoom=scale.toFixed(3)
    canvas.dataset.frames=String(1+Number(canvas.dataset.frames||0))
    canvas.dataset.triangles=String(renderer.info.render.triangles)
    if(quality==='auto'&&lastTime&&now-lastTime<140){
      slow=now-lastTime>35?slow+1:Math.max(0,slow-1)
      if(slow>=4&&ratio>.8){ratio=Math.max(.8,ratio*.81);slow=0;invalidate()}
    }
    lastTime=now
  }
  function update(next:Frame){
    const first=!frame,changed=frame&&next.selected!==frame.selected
    if(!first&&JSON.stringify(frame)===JSON.stringify(next))return
    frame=next
    if(first){
      setView(initial,false)
      if(opening&&!reduced()){
        pose={eye:v(0,1.56,4.29),aim:v(0,1.17,.45),fov:65}
        transitionTo(1450)
      }
    }else if(changed)setView('inspect')
    else if(next.trace&&mode!=='orbit')setView('orbit')
    else invalidate()
  }
  function walk(distance:number,side=0,repeat=false){
    if(mode!=='walk')setView('walk',false)
    const x=position.x+distance*Math.sin(yaw)+side*Math.cos(yaw)
    const z=position.z-distance*Math.cos(yaw)+side*Math.sin(yaw)
    const allowed=(a:number,b:number)=>Math.abs(b)<5.03&&Math.abs(a)<6.55&&
      (Math.abs(b)>3.04||[1.54,3.66].every(center=>Math.abs(Math.abs(a)-center)>.82))
    if(allowed(x,position.z))position.x=x
    if(allowed(position.x,z))position.z=z
    transitionTo(repeat?0:120)
  }
  function zoom(factor:number,duration=0){
    const next=clamp(scale*factor,.76,mode==='inspect'?3.5:mode==='orbit'?2.4:2.65)
    if(next===scale)return false
    scale=next
    // Wheel and pinch already stream intermediate positions. Restarting a tween
    // per event can keep the camera at its first frame until the gesture stops.
    transitionTo(duration)
    return true
  }
  function move(op:CameraMove){
    if(op==='reset')return setView(initial)
    if(op==='focus')return setView('inspect')
    if(op==='walk'||op==='orbit'||op==='aisle')return setView(op)
    if(op==='forward'||op==='back')return walk(op==='forward'?.34:-.34)
    if(op==='left'||op==='right'){
      const delta=op==='left'?-.23:.23
      if(mode==='aisle'||mode==='walk')yaw+=delta
      else if(mode==='orbit')angle+=delta
      else angle=clamp(angle+delta,-1.08,1.08)
      transitionTo(160)
    }else zoom(op==='in'?1.23:1/1.23,160)
  }
  type Point={x:number;y:number}
  const pointers=new Map<number,Point>()
  let drag:{x:number;y:number;start:number;tilt:number;moved:boolean}|null=null
  function span(){
    const [a,b]=pointers.values()
    return Math.max(1,Math.hypot(a.x-b.x,a.y-b.y))
  }
  const looking=()=>mode==='walk'||mode==='aisle'
  function begin(e:PointerEvent){
    if(e.button!==0||pointers.size>=2)return
    canvas.focus({preventScroll:true})
    canvas.setPointerCapture(e.pointerId)
    pointers.set(e.pointerId,{x:e.clientX,y:e.clientY})
    drag=pointers.size===1?{x:e.clientX,y:e.clientY,start:looking()?yaw:angle,tilt:looking()?head:pitch,moved:false}:null
  }
  function pan(e:PointerEvent){
    const point=pointers.get(e.pointerId)
    if(!point)return
    const before=pointers.size===2?span():0
    point.x=e.clientX;point.y=e.clientY
    if(before){zoom(span()/before);return}
    if(!drag)return
    if(!drag.moved&&Math.hypot(point.x-drag.x,point.y-drag.y)<=5)return
    drag.moved=true
    const dx=(e.clientX-drag.x)*.006,dy=(e.clientY-drag.y)*.005
    if(looking()){yaw=drag.start-dx;head=clamp(drag.tilt+dy,-1.19,1.18)}
    else{
      angle=drag.start-dx
      if(mode==='inspect')angle=clamp(angle,-1.08,1.08)
      pitch=clamp(drag.tilt+dy,mode==='orbit'?.32:-.49,mode==='orbit'?1.46:.65)
    }
    transitionTo(0)
  }
  function end(e:PointerEvent){
    if(!pointers.delete(e.pointerId))return
    const tap=drag&&!drag.moved&&Math.hypot(e.clientX-drag.x,e.clientY-drag.y)<=5
    drag=null
    if(e.type!=='pointerup'||!tap)return
    const r=canvas.getBoundingClientRect(),ray=new Raycaster()
    ray.setFromCamera(new Vector2((e.clientX-r.left)*2/r.width-1,1-2*(e.clientY-r.top)/r.height),camera)
    let nearest=Infinity,id=''
    const hit=new Vector3()
    for(const box of boxes){
      if(!ray.ray.intersectBox(box.bounds,hit))continue
      const d=hit.distanceTo(camera.position)
      if(d<nearest){nearest=d;id=box.id}
    }
    if(id)choose(id)
  }
  function wheel(e:WheelEvent){
    if(!e.deltaY)return
    const unit=e.deltaMode===1?16:e.deltaMode===2?canvas.clientHeight:1
    const delta=clamp(e.deltaY*unit,-180,180)
    // Chromium sends a trackpad pinch as a Ctrl-wheel, even without focus.
    const changed=zoom(Math.exp(-delta*(e.ctrlKey?.01:.0025)))
    if(changed||e.ctrlKey)e.preventDefault()
  }
  // Desktop Safari sends gesture events instead of Ctrl-wheel. On a touch
  // screen the two captured pointers above already handle the same pinch.
  let lastGesture=1
  function gesture(e:Event){
    e.preventDefault()
    const amount=(e as Event & {scale:number}).scale
    if(!(amount>0))return
    if(e.type==='gesturechange'&&!pointers.size)zoom(amount/lastGesture)
    lastGesture=amount
  }
  function keypress(e:KeyboardEvent){
    if(e.ctrlKey||e.metaKey||e.altKey)return
    switch(e.key.toLowerCase()){
      case 'w':case 'arrowup':walk(.24,0,e.repeat);break
      case 's':case 'arrowdown':walk(-.24,0,e.repeat);break
      case 'a':walk(0,-.24,e.repeat);break
      case 'd':walk(0,.24,e.repeat);break
      case 'r':case 'f':
        if(mode!=='walk')setView('walk',false)
        position.y=clamp(position.y+(e.key.toLowerCase()==='r'?.14:-.14),.42,2.18)
        transitionTo(e.repeat?0:120);break
      case 'enter':setView('inspect');break
      default:return
    }
    e.preventDefault()
  }
  const observer=new ResizeObserver(invalidate)
  observer.observe(canvas)
  canvas.addEventListener('keydown',keypress)
  canvas.addEventListener('pointerdown',begin)
  canvas.addEventListener('pointermove',pan)
  canvas.addEventListener('pointerup',end)
  canvas.addEventListener('pointercancel',end)
  canvas.addEventListener('lostpointercapture',end)
  canvas.addEventListener('wheel',wheel,{passive:false})
  canvas.addEventListener('gesturestart',gesture,{passive:false})
  canvas.addEventListener('gesturechange',gesture,{passive:false})
  canvas.addEventListener('webglcontextlost',failed)
  return {update,move,dispose(){
    disposed=true
    cancelAnimationFrame(request)
    observer.disconnect()
    canvas.removeEventListener('keydown',keypress)
    canvas.removeEventListener('pointerdown',begin)
    canvas.removeEventListener('pointermove',pan)
    canvas.removeEventListener('pointerup',end)
    canvas.removeEventListener('pointercancel',end)
    canvas.removeEventListener('lostpointercapture',end)
    canvas.removeEventListener('wheel',wheel)
    canvas.removeEventListener('gesturestart',gesture)
    canvas.removeEventListener('gesturechange',gesture)
    canvas.removeEventListener('webglcontextlost',failed)
    target?.dispose();model.dispose();key.shadow.dispose()
    renderer.dispose();renderer.forceContextLoss()
  }}
}
