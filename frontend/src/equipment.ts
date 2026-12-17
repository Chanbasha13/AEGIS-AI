import {
  BufferGeometry, CanvasTexture, Color, Float32BufferAttribute, Mesh, MeshStandardMaterial,
  SRGBColorSpace, Vector3
} from 'three'
import {sites} from './topology'

// One world unit is a metre. Row letters and bay numbers match the floor plan.
export const cabinets=sites.map((node,index)=>{
  const row='ABCD'.indexOf(node.code[0])
  const x=[-3.66,-1.54,1.54,3.66][row]
  const facing=[-1,1,-1,1][row]
  return {...node,index,x,z:(Number(node.code[1])-4)*.8,facing,front:x+facing*.6}
})
export type Cabinet=typeof cabinets[number]
export const rack=(id:string)=>cabinets.find(c=>c.id===id)!

// The panel artwork is printed in one shared atlas. Each server body, drive rail,
// patch panel, handle and fibre bundle has independent depth in the enclosure.
const size=2048
type Region=[number,number,number,number]
function atlas(low:boolean){
  const canvas=document.createElement('canvas')
  canvas.width=canvas.height=low?size/2:size
  const ctx=canvas.getContext('2d')!
  if(low)ctx.scale(.5,.5)
  function rect(x:number,y:number,w:number,h:number,color:string){
    ctx.fillStyle=color;ctx.fillRect(x,y,w,h)
  }
  function lettering(text:string,x:number,y:number,height:number,color:string){
    ctx.font='bold '+height+'px Menlo, monospace'
    ctx.fillStyle=color
    ctx.fillText(text,x,y)
  }
  const vents=(x:number,y:number,w:number,h:number,step=6)=>{
    for(let r=0;r<h/step;r++){
      for(let c=0;c<w/step-1;c++)
        rect(x+c*step+(r%2)*step*.5,y+r*step,step*.62,step*.72,'#080e10')
    }
  }
  rect(0,0,size,size,'#141a1c')
  const plates:Region[]=[]
  for(let style=0;style<4;style++){
    const y0=style*250
    plates.push([0,y0,1000,240])
    for(let row=0;row<2;row++){
      const y=y0+row*120
      rect(0,y,1000,116,'#333c40')
      rect(0,y,1000,4,'#929b9b')
      for(const x of [0,937]){
        rect(x,y+6,62,105,'#171e23')
        rect(x+6,y+21,6,56,'#52636b')
        rect(x+22,y+18,26,6,'#738c97')
        rect(x+22,y+68,25,16,'#090e12')
        rect(x+24,y+73,20,4,'#526674')
      }
      if(style===0||style===1){
        const count=style===0?8:12
        for(let j=0;j<count;j++){
          const w=860/count,x=70+j*w
          rect(x,y+6,w-4,102,'#111619')
          rect(x+4,y+10,w-12,94,style?'#546068':'#3d474c')
          vents(x+8,y+15,w-15,46,6)
          rect(x+8,y+72,w-17,20,'#171d20')
          if((j+row)%3===0)rect(x+12,y+24,19,10,'#9babad')
          rect(x+10,y+74,w-24,3,'#70797d')
          rect(x+w-20,y+75,7,23,j%3===0?'#248da1':'#303d44')
          rect(x+8,y+96,10,3,'#7eada1')
        }
      }else if(style===2){
        for(let k=0;k<24;k++){
          const x=72+k*35
          rect(x,y+16,31,34,'#929998')
          rect(x+2,y+18,27,26,'#0c1215')
          rect(x+3,y+27,24,14,'#323d40')
          rect(x+4,y+50,8,4,'#647278')
          lettering(String(k+1),x+3,y+68,10,'#c4cecf')
          rect(x,y+77,31,24,'#151b20')
        }
      }else{
        vents(78,y+10,840,92,7)
        rect(380,y+33,240,40,'#242d31')
        lettering('COMPUTE    /    2U',404,y+58,16,'#d4d9d9')
      }
    }
  }
  // Cold aisle grates and return air louvres.
  rect(0,1010,980,980,'#939ea0')
  for(let j=0;j<5;j++)for(let k=0;k<44;k++){
    rect(18+j*192,1034+k*21,172,12,'#273338')
    rect(18+j*192,1046+k*21,172,3,'#cad1d1')
  }
  const tags:Region[]=[]
  for(const c of cabinets){
    const x=1000+(c.index%2)*520,y=Math.floor(c.index/2)*84
    rect(x,y,512,80,'#d9dedb')
    rect(x,y,105,80,'#182127')
    lettering(c.code,x+12,y+58,50,'#f8f6ed')
    lettering(c.id.toUpperCase(),x+119,y+51,26,'#141c20')
    tags.push([x,y,512,80])
  }
  rect(1000,1110,1024,416,'#c2cbce')
  lettering('01',1032,1410,302,'#29383f')
  lettering('DATA HALL',1472,1257,83,'#29383f')
  lettering('COLD AISLE',1481,1354,47,'#354348')
  rect(1481,1400,460,18,'#b37422')
  rect(1000,1540,1024,490,'#343e43')
  vents(1010,1550,1008,465,10)
  // Row stencils share the unused lower edge of the atlas with the equipment.
  const rows:Region[]=[]
  for(let i=0;i<4;i++){
    const x=1010+i*248
    rect(x,1820,236,198,'#222e32')
    rect(x,1820,12,198,'#e4aa45')
    lettering('ROW',x+31,1870,31,'#c9d3d5')
    lettering('ABCD'[i],x+115,1988,166,'#e1e5de')
    rows.push([x,1820,236,198])
  }
  const texture=new CanvasTexture(canvas)
  texture.colorSpace=SRGBColorSpace
  texture.anisotropy=4
  return {texture,plates,tags,rows,grille:[0,1010,980,980] as Region,
    sign:[1000,1110,1024,416] as Region,screen:[1000,1540,1024,266] as Region}
}

export function panelBatch(low:boolean){
  const {texture,plates,tags,rows,grille,sign,screen}=atlas(low)
  const positions:number[]=[],uv:number[]=[],indices:number[]=[],tints:number[]=[]
  // Generate indexed, front-facing quads in the coordinates of a rack or floor.
  function face(center:Vector3,right:Vector3,up:Vector3,region:Region,tint='#ffffff'){
    const [x,y,w,h]=region
    const offset=positions.length/3
    const color=new Color(tint)
    for(const [a,b] of [[0,0],[1,0],[1,1],[0,1]]){
      const p=center.clone().addScaledVector(right,a-.5).addScaledVector(up,b-.5)
      positions.push(p.x,p.y,p.z)
      uv.push((x+1+a*(w-2))/size,1-(y+1+(1-b)*(h-2))/size)
      tints.push(color.r,color.g,color.b)
    }
    indices.push(offset,offset+1,offset+2,offset,offset+2,offset+3)
  }
  for(const c of cabinets){
    const front=(y:number,w:number,h:number,region:Region,depth=.016)=>
      face(new Vector3(c.front+c.facing*depth,y,c.z),new Vector3(0,0,-c.facing*w),new Vector3(0,h,0),region)
    front(2.052,.656,.082,tags[c.index],.059)
    front(1.873,.504,.108,plates[2])
    front(.174,.518,.14,screen)
    for(let j=0;j<12;j++){
      const style=c.id.endsWith('-db')||c.id.includes('store')?1:c.id.includes('gateway')||c.id==='edge-balancer'?2:
        (j+c.index)%4===0?3:0
      front(.338+j*.126,.503,.118,plates[style])
    }
    // Perforated top panels and a bay identifier visible from overhead.
    face(new Vector3(c.x,2.109,c.z),new Vector3(0,0,-c.facing*.67),new Vector3(-c.facing*.91,0,0),screen)
    face(new Vector3(c.front-c.facing*.13,2.114,c.z),new Vector3(0,0,-c.facing*.71),new Vector3(-c.facing*.148,0,0),tags[c.index])
  }
  for(const x of [-.59,.59])for(let j=-4;j<=4;j++)
    face(new Vector3(x,.008,j*.6),new Vector3(.554,0,0),new Vector3(0,0,-.554),grille,'#c9d0ce')
  // Labels face the approaching operator at each end of the four rows.
  for(const [i,x] of [-3.66,-1.54,1.54,3.66].entries()){
    for(const dir of [-1,1]){
      face(new Vector3(x,.009,dir*3.31),new Vector3(dir*.62,0,0),new Vector3(0,0,-dir*.52),rows[i])
      face(new Vector3(x,1.745,dir*2.805),new Vector3(dir*.34,0,0),new Vector3(0,.286,0),rows[i])
    }
  }
  const openCount=indices.length
  for(const x of [-2.55,2.55]){
    face(new Vector3(x,1.37,-5.44),new Vector3(1.28,0,0),new Vector3(0,2.17,0),grille,'#b2bcbc')
  }
  face(new Vector3(0,2.77,-5.65),new Vector3(1.32,0,0),new Vector3(0,.52,0),sign)
  const geo=new BufferGeometry()
  geo.setAttribute('position',new Float32BufferAttribute(positions,3))
  geo.setAttribute('uv',new Float32BufferAttribute(uv,2))
  geo.setAttribute('color',new Float32BufferAttribute(tints,3))
  geo.setIndex(indices)
  geo.computeVertexNormals()
  const panels=new Mesh(geo,new MeshStandardMaterial({map:texture,roughness:.54,metalness:.39,vertexColors:true}))
  panels.userData.openCount=openCount
  return panels
}
