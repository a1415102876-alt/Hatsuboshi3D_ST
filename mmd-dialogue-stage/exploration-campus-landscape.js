import * as THREE from './vendor/three/build/three.module.js';

// Coordinates of the top step across the curved entrance stairway.
const lip = [[-46,-21.5],[-41,-22.5],[-35,-24.2],[-29.6,-26.7],[-24.7,-29.5],
    [-19.7,-32.4],[-14.4,-35.8],[-9.2,-38.8],[-3.7,-41.6],[5.6,-45.4],
    [11.6,-47.4],[17.9,-49],[22.4,-49.6],[29,-49.6]];

export function stairEdge(x) {
    for (let i=1;i<lip.length;i++) {
        const [a,b] = lip[i-1], [c,d] = lip[i];
        if (x<=c) return b+(d-b)*Math.max(0,(x-a)/(c-a));
    }
    return lip.at(-1)[1];
}

export function createLandscape(parts, hall) {
    const root = new THREE.Group(), resources = new Set(), trunks = [];
    root.name = 'campus-connections';
    const own = item => { resources.add(item); return item; };
    function material(source, name, tint, gain=1) {
        const original = parts[source].getObjectByName('Geo_'+name)?.material;
        const map = original?.uniforms?.gkMap?.value || original?.map;
        const mat = own(new THREE.MeshBasicMaterial({ map:map || null, color:tint, side:THREE.DoubleSide }));
        // The exported base colours are unlit. Compensate for the noon
        // lightmaps that only exist on the original models.
        mat.color.multiplyScalar(gain);
        return mat;
    }
    const grass = material('toschool','ground3_2',0xedfffd,2.8);
    const woodland = material('toschool','ground3_2',0xa0d1c2,1.9);
    const path = material('toschool','nearground_7_2',0xffede6,2.05);
    const stone = material('hallexterior','ground1_1',0xfffaf7,2.35);
    const wall = material('toschool','ground3_3',0xb5c2cc,1.2);
    function sheet(name, points, y, mat, tile, hole) {
        const shape = new THREE.Shape(points.map(([x,z]) => new THREE.Vector2(x,-z)));
        if (hole) {
            const cut = new THREE.Path();
            cut.absarc(1,108,46.15,0,2*Math.PI,true);
            shape.holes.push(cut);
        }
        const geo = own(new THREE.ShapeGeometry(shape,80));
        const uv = geo.attributes.uv;
        for (let i=0; i<uv.count; ++i) uv.setXY(i,uv.getX(i)/tile,uv.getY(i)/tile);
        geo.rotateX(-Math.PI/2);
        const mesh = new THREE.Mesh(geo,mat);
        mesh.name = name;
        mesh.position.y = y;
        root.add(mesh);
        return mesh;
    }
    // A backing below the original paving only fills inter-set gaps.
    // Leave the bowl of the amphitheatre open through every upper layer.
    sheet('hills',[[-900,-850],[900,-850],[900,750],[-900,750]],-5,woodland,5);
    sheet('forecourt',[[-326,-67],[190,-67],[190,65],[-326,65]],-.14,grass,4);
    // Continue the approach beyond the last authored crossing, as far
    // as the tree line. Keep the original sidewalk and paint in front.
    const asphalt = own(new THREE.MeshBasicMaterial({color:0x65616b}));
    const lines = own(new THREE.MeshBasicMaterial({color:0xe6e5e1}));
    for (const [left,right] of [[-381,-108.25],[97.4,265]]) {
        sheet('street',[[left,6],[right,6],[right,17.8],[left,17.8]],-.01,asphalt,1);
        sheet('sidewalk',[[left,-1],[right,-1],[right,6],[left,6]],-.018,path,3);
        for (const z of [7,11.7,16.8]) {
            sheet('lane',[[left,z],[right,z],[right,z+.09],[left,z+.09]],0,lines,1);
        }
    }
    const plateau = [[-323,-153],[-46,-153],[-31,-163],[182,-163],[182,-51],
        [29,-49.6],...lip.slice(0,-1).reverse(),[-63,-21.5],[-68,-20],[-323,-20]];
    sheet('campus-green',plateau,2.94,grass,4,true);
    // Stone retaining faces below the plateau keep its profile solid
    // from the gate, the sports field and the far bank.
    function skirt(parent,points,y,base,closed=true) {
        const xyz = [], uv = [];
        points.forEach(([x,z],i) => {
            if (!closed && i===points.length-1) return;
            const [a,b] = points[(i+1)%points.length];
            const w = Math.hypot(x-a,z-b)/3, h = (y-base)/3;
            xyz.push(x,y,z,a,y,b,a,base,b, x,y,z,a,base,b,x,base,z);
            uv.push(0,h,w,h,w,0,0,h,w,0,0,0);
        });
        const g = own(new THREE.BufferGeometry());
        g.setAttribute('position',new THREE.Float32BufferAttribute(xyz,3));
        g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));
        parent.add(new THREE.Mesh(g,wall));
    }
    skirt(root,plateau,2.94,-5.1);
    const terrace = [[30,-52],[39,-52],[39,-56],[60,-56],[60,-52],[115.6,-52]];
    sheet('south-wing-base',terrace.slice(1,-1),4.69,grass,4);
    skirt(root,terrace,4.69,2.87,false);
    // Close the former exit to the removed upper gallery.
    const glazing = new THREE.Mesh(own(new THREE.BoxGeometry(2.62,3.8,.26)),
        own(new THREE.MeshBasicMaterial({color:0x3c4e6d})));
    glazing.position.set(49.5,10.43,-55.32);
    root.add(glazing);
    const court = [[-3.7,-41.6],[5.6,-45.4],[5.6,-62.7],[-3.7,-62.7]];
    sheet('central-walk',court,2.974,path,3);
    sheet('west-walk',[[-68,-106],[-44,-106],[-44,-98],[-68,-98]],2.98,stone,4);
    sheet('east-walk',[[46,-106],[75,-106],[97,-98],[97,-90],[74,-98],[46,-98]],2.982,stone,4);
    sheet('stair-approach',[[33,-76],[37,-80],[62,-86],[62,-81],[37,-72]],2.971,stone,4);
    sheet('west-stair-landing',[...lip.slice(0,9),[-3.7,-55],[-68,-55],[-68,-45],[-46,-45]],2.966,stone,4);
    sheet('east-stair-landing',[...lip.slice(9),[29,-55],[5.6,-55]],2.962,stone,4);
    // The edge by the bridge is flush with the last piece of hall paving.
    // The corner cut follows x+37=z in the hall's local frame.
    const shore = (x,z) => [hall.x+x*Math.cos(hall.yaw)+z*Math.sin(hall.yaw),
        hall.z+z*Math.cos(hall.yaw)-x*Math.sin(hall.yaw)];
    const bank = [[-485,-580],[400,-580],[400,-210],[95,-209],[11,-186],[-51,-195],
        shore(8,15),shore(-22,15),shore(-56,-19),[-204,-179],[-285,-166],[-485,-186]];
    sheet('hall-green',bank,hall.y-.08,grass,4);
    skirt(root,bank,hall.y-.08,-5.1);
    const water = material('rooftop','water_2',0x4d8195,.92);
    sheet('creek',[[-406,-239],[300,-239],[300,-135],[-406,-135]],-.65,water,22);

    // Reuse the gate's own trunk/canopy pair and lamps. Place groups of
    // trees along the banks and stock the crossings with landmarks.
    const gate = parts.toschool;
    gate.updateWorldMatrix(true,true);
    const inverse = gate.matrixWorld.clone().invert();
    // Only one forest horizon. Fit it around the combined perimeter so it
    // stays behind the buildings even when viewed from the roof or field.
    const far = gate.getObjectByName('Geo_wood4');
    if (far) {
        const belt = new THREE.Mesh(far.geometry,far.material);
        belt.matrixAutoUpdate = false;
        belt.matrix.makeTranslation(-72,-6,-122)
            .multiply(new THREE.Matrix4().makeScale(.48,.61,.48))
            .multiply(new THREE.Matrix4().makeTranslation(-55,0,159))
            .multiply(inverse).multiply(far.matrixWorld);
        root.add(belt);
    }
    const tree = ['Geo_wood0_std_LOD0_4','Geo_O_wood0_vgt_LOD0_56'].map(n=>gate.getObjectByName(n));
    const lamp = gate.getObjectByName('Geo_street0_8');
    function row(objects,locations,origin) {
        for (const source of objects) {
            if (!source) continue;
            const template = new THREE.Matrix4().makeTranslation(-origin[0],-origin[1],-origin[2])
                .multiply(inverse).multiply(source.matrixWorld);
            const batch = new THREE.InstancedMesh(source.geometry,source.material,locations.length);
            // Environment shaders use a scene-local lighting transform.
            const transform = new THREE.Matrix4();
            locations.forEach(([x,y,z,scale=1],i) => {
                transform.makeScale(scale,scale,scale).setPosition(x,y,z).multiply(template);
                batch.setMatrixAt(i,transform);
            });
            batch.computeBoundingSphere();
            root.add(batch);
            own(batch);
        }
    }
    const trees = [], lamps = [];
    for (const sign of [-1,1]) {
        for (const z of [-51,-59]) lamps.push([1+sign*5,3,z]);
        for (const z of [-58,-65]) trees.push([1+sign*10,3,z,1.26]);
        for (const x of [-65,-55,52,60]) lamps.push([x,3,-102+sign*4.6]);
        for (const x of [-59,-51,50,57]) {
            if (x>0 || sign<0) trees.push([x,3,-102+sign*10,1.3]);
        }
    }
    for (const x of [35,43,51,58]) {
        trees.push([x,2.94,-62-Math.sin(x)*2,1.45]);
        if (x>38) trees.push([x,2.94,-69-Math.cos(x)*2,1.22]);
    }
    for (const x of [-39,-32,-25,20,26]) trees.push([x,2.94,-58,1.32]);
    lamps.push([46,2.94,-73],[56,2.94,-76]);
    for (let i=0; i<57; i++) {
        const x = -312+8.4*i;
        if (x < -61 || x>43) trees.push([x,2.92,x>0?-157+2*Math.cos(i):-149+2*Math.sin(i),1.55+i%4*.2]);
        if (x < -70) trees.push([x,2.92,-24+Math.cos(i)*2,1.5+i%3*.25]);
    }
    for (let i=0;i<19;i++) {
        trees.push([167+Math.sin(i)*3,2.93,-154+i*6,1.6]);
        trees.push([-316+Math.sin(i)*3,2.93,-145+i*6.4,1.9]);
    }
    for (let i=0;i<17;i++) {
        const x = 29+7.5*i;
        trees.push([x,2.93,-150-Math.sin(i*2)*3,1.5+.2*(i%4)]);
    }
    const foreground = trees.length;
    // Vary the spacing and crown sizes on the far bank. Leave a clear
    // corridor by both ends of the bridge and around the original hall.
    for (let i=0;i<84;i++) {
        const x = -344+6.45*i;
        const z = -192+Math.sin(i*.41)*6;
        if (x<-155 || x>-61) trees.push([x,6.9,z-(x>18?27:11),1.7+(i%5)*.24]);
        if (x<-183 || x>-42) trees.push([x+Math.cos(i)*3,6.9,z-39,2.3+(i%6)*.21]);
        if (x<-120 || x>52) trees.push([x,2.94,-148-3*Math.sin(i*3),1.33+.31*(i%3)]);
        if (x<-104 || x>63) trees.push([x,-5,53+8*Math.sin(i*2),2.7+(i%5)*.2]);
        if (x<-228 || x>60) trees.push([x,6.9,-327+12*Math.sin(i),2.4+(i%4)*.4]);
    }
    for (const [x,y,z,r=1] of [...trees,...lamps]) {
        if (y>2 && y<4 && x>=-311 && x<=164 && z>=-152 && z<=-25) trunks.push([x,z,r*.32]);
    }
    // Soft contact shadows on the new paths, which have no baked lightmaps.
    const pixels = new Uint8Array(64*64*4);
    for (let i=0; i<64*64; ++i) {
        const r = Math.hypot(i%64-31.5,Math.floor(i/64)-31.5)/32;
        pixels.set([20,32,50,Math.round(118*Math.max(0,1-r*r)**2)],4*i);
    }
    const shade = own(new THREE.DataTexture(pixels,64,64));
    shade.magFilter = THREE.LinearFilter;
    shade.needsUpdate = true;
    const spots = own(new THREE.InstancedMesh(own(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2)),
        own(new THREE.MeshBasicMaterial({map:shade,transparent:true,depthWrite:false})),foreground));
    for (let i=0;i<foreground;i++) {
        const [x,,z,s] = trees[i];
        const y = Math.hypot(x-1,z+108)<47 || x<=-66 ? 3.015 : 2.948;
        spots.setMatrixAt(i,new THREE.Matrix4().makeScale(2.4*s,1,1.9*s).setPosition(x-.6*s,y,z+.28*s));
    }
    root.add(spots);
    row(tree,trees,[15,0,-19.1]);
    row([lamp],lamps,[-27,0,5.5]);
    const roadside = [], fence = [];
    for (let i=0;i<61;i++) {
        const x = -313+8*i;
        roadside.push([x,-.15,24+Math.cos(i)*2,1.72+.12*(i%3)]);
        if (x<-74) roadside.push([x,-.15,-6+Math.sin(i)*2,1.6]);
    }
    for (let i=1;i<=84;i++) fence.push([-68.5-2.94*i,0,-.9]);
    row(tree,roadside,[15,0,-19.1]);
    row([gate.getObjectByName('Geo_wall3_2')],fence,[-68.5,0,-.9]);

    // Beyond the playable edges use the courtyard's low-detail canopy.
    // Stagger groups and batch by grove to allow frustum culling.
    const canopy = parts.courtyard.getObjectByName('Geo_wood0_vgt');
    if (canopy) {
        canopy.updateWorldMatrix(true,false);
        const centre = new THREE.Box3().setFromObject(canopy).getCenter(new THREE.Vector3());
        const origin = centre.toArray();
        for (let gx=-5;gx<=3;gx++) for (let gz=-5;gz<=1;gz++) {
            const grove = [];
            for (let i=0;i<49;i++) {
                const t = 97*gx+57*gz+37*i;
                const x = 98*gx+14*(i%7)+Math.cos(t)*5;
                const z = 98*gz+14*Math.floor(i/7)+Math.sin(t)*5;
                if (Math.hypot(x+72,z+122)>522) continue;
                const northern = z<-244 && (x<-238 || x>0 || z<-352);
                if (!northern && !(z>-131 && (x<-334 || x>195 || z>32))) continue;
                const size = 2.25+Math.sin(t*.17)*.68;
                grove.push([x,(northern?7:z<65 && x>-326 && x<190 ? 1 : -3)+size*.97,z,size]);
            }
            if (grove.length) row([canopy],grove,origin);
        }
    }
    return { root, trunks, dispose(){ for (const item of resources) item.dispose(); } };
}
