import * as THREE from './vendor/three/build/three.module.js';

// Clip the shared ground sheets at the joins. A single exported mesh can
// contain both a pavement underfoot and half the low resolution campus.
// Interpolate all vertex channels, including the baked lightmap UVs.
export function trimSheet(mesh, matrix, [left,right,north,south], bank = false) {
    const {attributes,index} = mesh.geometry;
    const fields = Object.entries(attributes);
    const data = fields.map(() => []);
    const vertex = i => {
        const n = index ? index.getX(i) : i;
        const point = new THREE.Vector3().fromBufferAttribute(attributes.position,n).applyMatrix4(matrix);
        return { point, values:fields.map(([,a]) => Array.from({length:a.itemSize},(_,j) => a['get'+'XYZW'[j]](n))) };
    };
    function cut(poly,distance) {
        if (!poly.length) return poly;
        const out = [];
        let a = poly.at(-1);
        for (const b of poly) {
            const da = distance(a.point), db = distance(b.point);
            if ((da < 0) !== (db < 0)) {
                const t = da/(da-db);
                out.push({point:a.point.clone().lerp(b.point,t),
                    values:a.values.map((v,i)=>v.map((x,j)=>x+(b.values[i][j]-x)*t))});
            }
            if (db >= 0) out.push(b);
            a = b;
        }
        return out;
    }
    for (let i=0; i+2<(index?.count ?? attributes.position.count); i+=3) {
        let poly = [vertex(i),vertex(i+1),vertex(i+2)];
        poly = cut(cut(poly,p=>p.x-left),p=>right-p.x);
        poly = cut(cut(poly,p=>p.z-north),p=>south-p.z);
        if (bank) poly = cut(poly,p=>p.x+37-p.z);
        for (let j=2; j<poly.length; ++j) {
            for (const v of [poly[0],poly[j-1],poly[j]]) v.values.forEach((values,k)=>data[k].push(...values));
        }
    }
    if (!data[0].length) { mesh.visible = false; return; }
    const clipped = new THREE.BufferGeometry();
    fields.forEach(([name,attribute],i) => {
        clipped.setAttribute(name,new THREE.Float32BufferAttribute(data[i],attribute.itemSize));
    });
    mesh.geometry = clipped;
}

// Rectangles are in each export's own XZ coordinates. Keep the source
// architecture and props; discard duplicate horizons and stand-in buildings.
const limits = {
    ground:[-116,131,-66,61],
    hallexterior:[-56,95,-136,15],
    schoolgarden:[-37,79,-48,86],
    toschool:[-119,119,-52,62],
};
function selectMesh(key, name, x, y, z) {
    if (/^shielding/i.test(name)) return false;
    if (key === 'courtyard') {
        if (/^(school|wood\d+$|farground|stairs0_1$|ground_00_std06_\d$|brick1_2$|bridge0)/.test(name)) return false;
        return Math.hypot(x,z) < 48;
    }
    if (key === 'toschool') {
        if (/^schoolbuilding0($|_stco)/.test(name)) return true;
        if (/^(wood[04]$|wood2(?:_\d+)?$|riverbed|waterstone|farground|bridge|school$|schoolbuilding0_2)/.test(name)) return false;
        if (z < -42 && Math.abs(x-1)<7 && /^(plant|street|low|wood)/.test(name)) return false;
        if (y>2.8 && z < -39 && /^(wood1|street|plant)/.test(name)) return false;
    } else if (key === 'ground') {
        if (/^(wood\d+$|polySurface|farground[0134]|school|bridge|gate)/.test(name)) return false;
    } else if (key === 'schoolgarden') {
        if (/^(wood\d+$|schoolbuilding|ground3_)/.test(name)) return false;
    } else if (key === 'hallexterior') {
        if (/^wood\d+$/.test(name) || x+37<z) return false;
    }
    const [l,r,n,s] = limits[key];
    return x>=l && x<=r && z>=n && z<=s;
}

const sheets = {
    ground:/^(farground2_|grassfield0|flowerblock0)/,
    schoolgarden:/^ground4_/,
    hallexterior:/^(road|CombineGp|ground[45]|green_)/,
    toschool:/^(nearground_5|ground[12]_|courtyard_|school$)/,
};

export function trimCampusPart(key,root) {
    if (key === 'rooftop') return;
    root.updateWorldMatrix(true,true);
    const inverse = root.matrixWorld.clone().invert();
    const matrix = new THREE.Matrix4(), box = new THREE.Box3(), centre = new THREE.Vector3();
    root.traverseVisible(mesh => {
        if (!mesh.isMesh) return;
        const name = mesh.name.replace(/^Geo_/,'');
        matrix.multiplyMatrices(inverse,mesh.matrixWorld);
        if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
        box.copy(mesh.geometry.boundingBox).applyMatrix4(matrix);
        box.getCenter(centre);
        if (sheets[key]?.test(name)) {
            // At the gate, keep the south wing only. Its connecting gallery
            // and duplicate north wing would block the road to the garden.
            const rect = name.startsWith('courtyard_') ? [-8,10,-45.5,-35]
                : name==='school' ? [40,60,-55.38,0] : limits[key];
            const [l,r,n,s] = rect;
            if (box.max.x<l || box.min.x>r || box.max.z<n || box.min.z>s) mesh.visible = false;
            else if (box.min.x<l || box.max.x>r || box.min.z<n || box.max.z>s || (key==='hallexterior' && box.min.x+37<box.max.z)) {
                trimSheet(mesh,matrix,rect,key==='hallexterior');
            }
        } else {
            mesh.visible = selectMesh(key,name,centre.x,centre.y,centre.z);
        }
    });
}
