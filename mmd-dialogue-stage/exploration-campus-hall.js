import { Group, Matrix4, Mesh, Vector3 } from './vendor/three/build/three.module.js';

// Centre of the radial fan shared by Geo_hallexterior2, 11 and 12.
const centreZ = -69.664932;

export function completeHall(root) {
    const existing = root.getObjectByName('CampusHallRear');
    if (existing) return existing;
    const rear = new Group();
    rear.name = 'CampusHallRear';
    root.updateWorldMatrix(true,true);
    const inverse = root.matrixWorld.clone().invert();
    const turn = new Matrix4().makeRotationY(Math.PI).setPosition(0,0,2*centreZ);

    // Keep the original vertex channels (particularly the lightmap UVs)
    // and share the stage material. Select complete bays in scene space.
    function sector(part, include) {
        const source = root.getObjectByName(typeof part === 'number' ? 'Geo_hallexterior'+part : part);
        if (!source?.isMesh) return;
        const local = new Matrix4().multiplyMatrices(inverse,source.matrixWorld);
        const { index, attributes:{position} } = source.geometry;
        const a = new Vector3(), b = new Vector3(), c = new Vector3();
        const triangles = [];
        for (let i=0; i+2<(index?.count ?? position.count); i+=3) {
            const ia = index ? index.getX(i) : i;
            const ib = index ? index.getX(i+1) : i+1;
            const ic = index ? index.getX(i+2) : i+2;
            a.fromBufferAttribute(position,ia).applyMatrix4(local);
            b.fromBufferAttribute(position,ib).applyMatrix4(local);
            c.fromBufferAttribute(position,ic).applyMatrix4(local);
            const x = (a.x+b.x+c.x)/3, z = (a.z+b.z+c.z)/3-centreZ;
            const angle = Math.atan2(x,z)*180/Math.PI;
            if (include(angle,Math.max(a.y,b.y,c.y),Math.min(a.y,b.y,c.y),x,z)) triangles.push(ia,ib,ic);
        }
        if (!triangles.length) return;
        const geometry = source.geometry.clone();
        geometry.setIndex(triangles);
        const mesh = new Mesh(geometry,source.material);
        mesh.name = 'Rear_'+source.name;
        mesh.matrix.multiplyMatrices(turn,local);
        mesh.matrixAutoUpdate = false;
        rear.add(mesh);
    }

    // The dome's front mesh also contains the centre of both side sectors.
    // The rear cornice up to y=13.4834 is already present in mesh 12.
    sector(2,a=>Math.abs(a)<=45);
    sector(11,(a,y)=>y>13.5 && Math.abs(a)<=45);
    sector(16,a=>Math.abs(a)<44.5);
    // Mesh 6 is an inward-facing shell. Restore the exterior columns,
    // frames, glazing and lobby, leaving the full circular balcony intact.
    sector(9,a=>Math.abs(a)<43);
    sector(15,a=>Math.abs(a)<=45);
    sector(4,(_a,_y,low,x,z)=>low<4.48 && x*x+z*z>38.55**2);
    // The tower's inner panels and the entrance frames have staggered
    // joints. Their outermost column is already present on only one side.
    sector(10,(a,y)=>y>9 ? a>-43.17 && a<46.83 : Math.abs(a)<=45);
    sector(1,a=>a>-38 && a<36.85);
    sector('Geo_window',(a,y)=>Math.abs(a)<(y<5 ? 55 : 45));
    root.add(rear);
    return rear;
}
