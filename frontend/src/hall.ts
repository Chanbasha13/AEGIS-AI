import {
  BoxGeometry, BufferGeometry, CanvasTexture, CatmullRomCurve3, Color, Float32BufferAttribute, InstancedMesh,
  Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, RepeatWrapping, Scene,
  SRGBColorSpace, TextureLoader, TubeGeometry, Vector2, Vector3
} from 'three'
import {cabinets,rack,panelBatch} from './equipment'
import {wire,signal,palette,type Frame} from './topology'

type Part=[number,number,number,number,number,number,string]
const lacquer='#242a30',gasket='#0e1317',rail='#717d83',zinc='#abb5b8',concrete='#b8bfbd'

function tiles(quality:string,refresh:()=>void){
  const loader=new TextureLoader()
  const map=(name:string)=>{
    const t=loader.load('/materials/'+name+'.jpg',refresh)
    t.repeat.set(5,4)
    t.wrapS=t.wrapT=RepeatWrapping
    t.anisotropy=2
    return t
  }
  const color=map('Color')
  color.colorSpace=SRGBColorSpace
  const geo=new PlaneGeometry(14.4,12,96,80).rotateX(-Math.PI/2)
  const points=geo.getAttribute('position'),colors=[]
  // Baked contact occlusion at the cabinet feet, independent of shadow-map quality.
  for(let i=0;i<points.count;i++){
    const x=Math.abs(points.getX(i)),z=Math.abs(points.getZ(i))
    const edge=Math.max(0,Math.min(Math.abs(x-1.54),Math.abs(x-3.66))-.60)
    const d=Math.hypot(edge,Math.max(0,z-2.8))
    const a=.98-.76*Math.exp(-d*4)-.14*Math.min(1,Math.abs(z/6))
    colors.push(a*.95,a,a)
  }
  geo.setAttribute('color',new Float32BufferAttribute(colors,3))
  const mesh=new Mesh(geo,new MeshStandardMaterial({
    map:color,color:'#aebdcb',vertexColors:true,roughness:.48,metalness:.1,
    ...(quality==='low'?{}:{aoMap:map('AmbientOcclusion'),normalMap:map('NormalGL'),
      normalScale:new Vector2(.24,.24),roughnessMap:map('Roughness')})
  }))
  mesh.receiveShadow=true
  return mesh
}

// One indexed cable mesh. Curved runs have a deliberately gentle bend radius.
function cables(low:boolean){
  const positions:number[]=[],normals:number[]=[],indices:number[]=[],colors:number[]=[]
  const add=(points:Vector3[],radius:number,ink:string)=>{
    const path=new TubeGeometry(new CatmullRomCurve3(points),low?8:12,radius,low?4:5,false)
    const base=positions.length/3,tint=new Color(ink)
    positions.push(...path.attributes.position.array)
    normals.push(...path.attributes.normal.array)
    for(let i=0;i<path.attributes.position.count;i++)colors.push(tint.r,tint.g,tint.b)
    for(const i of path.index!.array)indices.push(base+i)
    path.dispose()
  }
  for(const c of cabinets){
    const point=(dx:number,y:number,dz:number)=>new Vector3(c.front+c.facing*dx,y,c.z+dz)
    for(let i=0;i<10;i++){
      const side=i<5?-1:1,b=(i%5)*.011
      const start=side*(.045+b*4)
      add([point(.02,1.89,start),point(.056,1.89,start),point(.072,1.81-b,start+side*.035),
        point(.072,1.78-b,side*.22),point(.053,1.86-b,side*(.275+b)),point(.015,1.99,side*(.275+b))],
        i%4===0?.0025:.004,['#166592','#ca901d','#1a7faf','#d5ac40','#3f535e'][i%5])
    }
    for(let j=0;j<4;j++){
      const d=j*.035
      add([point(-.23,2.1,.15+d),point(-.23,2.23,.15+d),point(-.35,2.43,.18+d),
        point(-.51,2.54,.24+d),point(-.58,2.57,.48+d)],.012,j===0?'#a16b24':'#202b36')
    }
  }
  const geometry=new BufferGeometry()
  for(const [key,values] of [['position',positions],['normal',normals],['color',colors]] as const)
    geometry.setAttribute(key,new Float32BufferAttribute(values,3))
  geometry.setIndex(indices)
  return new Mesh(geometry,new MeshStandardMaterial({vertexColors:true,roughness:.67}))
}

export function buildHall(scene:Scene,quality:string,refresh:()=>void){
  const solids:Part[]=[],lamps:Part[]=[],doors:Part[]=[]
  function box(...p:Part){solids.push(p)}
  function glow(...p:Part){lamps.push(p)}
  box(0,-.095,0,14.45,.18,12.05,'#525e66')
  for(let i=-12;i<=12;i++)box(i*.6,.001,0,.006,.003,12,'#53616b')
  for(let j=-10;j<=10;j++)box(0,.001,j*.6,14.4,.003,.006,'#53616b')
  for(const sign of [-1,1]){
    box(sign*.925,.005,0,.027,.006,6.02,'#d69a2f')
    for(const x of [1.54,3.66]){
      box(sign*x,.072,0,1.2,.14,5.64,gasket)
      // Galvanized overhead ladder tray and bundled power feeds.
      for(const side of [-1,1])box(sign*x+side*.27,2.53,0,.045,.14,5.94,rail)
      for(let k=-17;k<=17;k++)box(sign*x,2.48,k*.17,.52,.035,.04,zinc)
      for(let k=-2;k<=2;k++)box(sign*x+k*.076,2.535,0,.061,.067,5.8,k===1?'#915f20':'#223040')
    }
  }
  for(const c of cabinets){
    function unit(depth:number,y:number,offset:number,d:number,h:number,w:number,color:string){
      box(c.front+depth*c.facing,y,c.z+offset,d,h,w,color)
    }
    unit(-.63,1.095,0,1.143,1.99,.786,lacquer)
    unit(-.036,1.055,0,.065,1.93,.728,gasket)
    unit(-.57,2.075,0,1.15,.065,.79,rail)
    unit(.032,2.05,0,.05,.103,.757,lacquer)
    unit(-1.208,1.03,0,.027,1.81,.704,'#151a1c')
    for(let side of [-1,1]){
      unit(.038,1.048,side*.366,.082,1.91,.036,'#4b555b')
      unit(-.54,1.03,side*.393,1.10,1.93,.008,'#313940')
      unit(.008,1.038,side*.267,.035,1.88,.02,rail)
      unit(-1.22,1.032,side*.339,.057,1.87,.028,rail)
      for(let i=0;i<20;i++)unit(.024,.317+i*.071,side*.269,.015,.014,.013,'#151a1d')
    }
    // Rack PDUs, handles, mounting ears, individually racked chassis and patch switch.
    unit(.014,1.025,-.311,.046,1.77,.062,'#282e32')
    unit(.033,1.01,.321,.046,.295,.035,'#929da2')
    unit(.062,1.01,.321,.022,.215,.024,gasket)
    unit(.00,1.871,0,.031,.126,.525,rail)
    for(let j=0;j<12;j++){
      const y=.338+j*.126
      unit(-.02,y,0,.068,.123,.518,'#303a41')
      unit(.02,y-.061,0,.026,.005,.52,'#0a1013')
      unit(.032,y,-.314,.014,.039,.031,'#0a1013')
      for(const side of [-1,1])unit(.027,y,.248*side,.022,.077,.018,rail)
    }
    // Smoked door front. A selected cabinet opens for a closer inspection.
    doors.push([c.front+c.facing*.087,1.035,c.z,.007,1.867,.689,'#3e5860'])
  }
  // Empty rack positions are occupied by in-row coolers, connected to the return duct.
  for(const [x,z,dir] of [[-1.54,0,1],[3.66,-2.4,1],[3.66,2.4,1]]){
    box(x,1.1,z,1.16,1.99,.77,'#66757b')
    box(x+dir*.586,1.05,z,.035,1.76,.666,'#0d1217')
    for(let j=0;j<48;j++)box(x+dir*.605,.218+j*.035,z,.019,.009,.65,'#63737b')
    box(x+dir*.603,1.993,z,.036,.11,.31,'#20262b')
    box(x,2.22,z,.58,.255,.49,'#717c80')
    box(x,2.367,z,.67,.04,.57,'#414f54')
  }
  for(const side of [-1,1]){
    for(const x of [1.54,3.66])for(const z of [-2.53,0,2.53]){
      box((x+.325)*side,2.27,z,.047,.44,.05,rail)
      box(x*side,2.46,z,.728,.048,.06,zinc)
    }
  }
  // Endcaps have removable service panels with captive fasteners and kick vents.
  for(const x of [-3.66,-1.54,1.54,3.66])for(const dir of [-1,1]){
    const z=dir*2.796
    box(x,1.11,z,1.146,1.956,.011,'#2d363c')
    for(const y of [.64,1.59]){
      box(x,y,z+dir*.005,1.068,.911,.006,'#39434a')
      for(const side of [-1,1])box(x+.46*side,y+.37,z+dir*.01,.024,.024,.008,zinc)
    }
    for(let k=0;k<6;k++)box(x,.27+.034*k,z+dir*.013,.82,.017,.012,gasket)
    for(const side of [-1,1])box(x+side*.528,.008,dir*3.31,.029,.006,.61,'#d69a2f')
  }
  const hallStart=solids.length,lampStart=lamps.length
  // Hide the building envelope for the cutaway camera.
  for(const side of [-1,1]){
    box(0,1.9,side*5.91,14.3,3.8,.16,concrete)
    box(7.01*side,1.9,0,.12,3.8,12,concrete)
    box(0,.085,side*5.8,14.3,.17,.06,rail)
    for(let j=-11;j<=11;j++)box(j*.6,1.86,side*5.82,.013,3.68,.02,'#79858a')
    box(0,1.25,side*5.77,1.95,2.5,.116,'#364850')
    for(const leaf of [-1,1]){
      box(.441*leaf,1.21,side*5.7,.866,2.39,.08,'#8c9ca2')
      box(.42*leaf,1.585,side*5.64,.45,.72,.052,'#2a3d48')
      box(.27*leaf,1.02,side*5.62,.48,.068,.081,zinc)
    }
    box(0,2.77,side*5.705,1.39,.566,.1,rail)
    for(const x of [-2.55,2.55]){
      box(x,1.29,5.632*side,1.43,2.56,.36,'#697781')
      for(let j=0;j<15;j++)box(x,.38+.14*j,side*5.43,1.28,.023,.047,rail)
    }
  }
  box(0,3.72,0,14.4,.08,12,'#6a7376')
  for(let z=-5.4;z<=5.4;z+=.6)box(0,3.65,z,13.96,.065,.04,zinc)
  for(const x of [-5.1,-2.64,0,2.64,5.1]){
    if(x!==0)box(x,3.38,0,.73,.48,11.7,'#99a5a8')
    for(let j=-3;j<=3;j++){
      box(x,3.017,j*1.54,.42,.108,1.48,rail)
      glow(x,2.959,j*1.54,.356,.014,1.395,'#f5faff')
      for(let k=-1;k<=1;k++)box(x,2.948,j*1.54+k*.418,.355,.015,.014,'#939da2')
    }
    for(let j=-2;j<=2;j++)box(x,3.335,j*1.88,.032,.717,.039,rail)
  }
  for(const side of [-1,1]){
    for(const x of [.58,.68,.82])box(x*side,3.35,0,.071,.09,11.62,x===.68?'#943f32':rail)
    for(let j=-3;j<=3;j++){
      const z=j*.8
      box(1.84*side,2.99,z,.083,1.135,.052,rail)
      box(1.535*side,2.411,z,.82,.043,.056,rail)
    }
    for(let j=-4;j<=4;j++){
      box(side*2.64,3.117,j*1.2,.698,.06,.6,gasket)
      for(let k=-4;k<=4;k++)box(side*2.64,3.08,j*1.2+k*.061,.67,.035,.019,zinc)
    }
  }

  const cube=new BoxGeometry()
  const metal=new MeshStandardMaterial({roughness:.48,metalness:.38})
  const light=new MeshBasicMaterial({toneMapped:false})
  // A perforated mesh sits behind the smoked inspection panels. Mipmaps keep
  // the small holes from shimmering as the camera moves along the aisle.
  const swatch=document.createElement('canvas')
  swatch.width=swatch.height=64
  const surface=swatch.getContext('2d')!
  surface.fillStyle='#fff';surface.fillRect(0,0,64,64)
  surface.fillStyle='#333'
  for(let i=-1;i<=4;i++)for(let j=0;j<4;j++){
    surface.beginPath();surface.arc(i*16+(j%2)*8,8+j*16,6.85,0,2*Math.PI);surface.fill()
  }
  const holes=new CanvasTexture(swatch)
  holes.wrapS=holes.wrapT=RepeatWrapping
  holes.repeat.set(24,65)
  const glass=new MeshStandardMaterial({transparent:true,alphaMap:holes,opacity:.42,roughness:.14,
    metalness:.39,depthWrite:false,bumpMap:quality==='low'?null:holes,bumpScale:.00031})
  const shell=new InstancedMesh(cube,metal,solids.length)
  const leds=new InstancedMesh(cube,light,2048)
  const fronts=new InstancedMesh(cube,glass,doors.length)
  const matrix=new Matrix4(),color=new Color()
  function fill(mesh:InstancedMesh,parts:Part[]){
    mesh.count=parts.length
    parts.forEach(([x,y,z,w,h,d,ink],i)=>{
      mesh.setMatrixAt(i,matrix.makeScale(w,h,d).setPosition(x,y,z))
      mesh.setColorAt(i,color.set(ink))
    })
    mesh.instanceMatrix.needsUpdate=true
    if(mesh.instanceColor)mesh.instanceColor.needsUpdate=true
  }
  fill(shell,solids)
  fill(fronts,doors)
  shell.castShadow=shell.receiveShadow=quality!=='low'
  const panels=panelBatch(quality==='low'),bundles=cables(quality==='low'),floor=tiles(quality,refresh)
  scene.add(shell,fronts,leds,panels,bundles,floor)
  // Cabling and transparent door reflections are useful at aisle distance only.
  let cutaway=false,lastDetail='',previous:Frame|undefined
  function update(f:Frame,overhead:boolean,inspection:boolean){
    const detail=overhead?'plan':inspection?'open-'+f.selected:'aisle'
    if(previous===f&&lastDetail===detail)return
    previous=f
    if(lastDetail!==detail){
      lastDetail=detail
      cutaway=overhead
      shell.count=cutaway?hallStart:solids.length
      panels.geometry.setDrawRange(0,cutaway?panels.userData.openCount:Infinity)
      bundles.visible=fronts.visible=!cutaway
      if(!cutaway)fill(fronts,doors.filter((_,i)=>!inspection||cabinets[i].id!==f.selected))
    }
    const visible:Part[]=[]
    for(const c of cabinets){
      const kind=signal(f,c.id)
      const measured=f.observed.includes(c.id)
      const ink=kind==='fault'||kind==='risk'?palette[kind]:measured?'#76b68d':'#667077'
      const highlighted=kind!=='normal'
      visible.push([c.front+.074*c.facing,2.049,c.z+.335,.018,.058,.043,ink])
      if(highlighted)visible.push([c.front+.085*c.facing,1.83,c.z-.365,.014,.29,.012,palette[kind]])
      if(!cutaway)for(let j=0;j<12;j++)
        visible.push([c.front+.042*c.facing,.341+j*.126,c.z+.225,.01,.009,.014,ink])
      if(cutaway){
        for(const side of [-1,1]){
          visible.push([c.x,2.122,c.z+side*.373,1.17,.014,.026,highlighted?palette[kind]:'#56646c'])
          visible.push([c.x+side*.584,2.122,c.z,.025,.014,.74,highlighted?palette[kind]:'#56646c'])
        }
      }
    }
    if(cutaway){
      f.links.forEach((l,i)=>{
        const state=wire(f,l)
        if(f.trace&&state==='normal')return
        const a=rack(l.from),b=rack(l.to)
        if(!a||!b)return
        const width=state==='normal'?.012:.035
        const ink=state==='normal'?'#6d7c84':palette[state]
        const y=2.72+i*.006,railZ=a.z+Math.sign(b.z-a.z)*.31
        const offset=(i%7-3)*.05
        for(const c of [a,b])visible.push([c.x+offset,(y+2.12)/2,c.z,width,y-2.12,width,ink])
        visible.push([a.x+offset,y,(a.z+railZ)/2,width,width,Math.abs(a.z-railZ)+width,ink])
        visible.push([(a.x+b.x)/2+offset,y,railZ,Math.abs(a.x-b.x)+width,width,width,ink])
        visible.push([b.x+offset,y,(b.z+railZ)/2,width,width,Math.abs(b.z-railZ)+width,ink])
      })
    }
    if(!cutaway)visible.push(...lamps.slice(lampStart))
    fill(leds,visible)
    leds.frustumCulled=false
  }
  return {update,dispose(){
    for(const mesh of [shell,fronts,leds])mesh.dispose()
    cube.dispose();metal.dispose();light.dispose();glass.dispose();holes.dispose()
    for(const mesh of [panels,bundles,floor]){
      const m=mesh.material
      for(const map of [m.map,m.aoMap,m.normalMap,m.roughnessMap])map?.dispose()
      m.dispose()
      mesh.geometry.dispose()
    }
  }}
}
