import { Texture } from './vendor/three/build/three.module.js';
import { collectSceneTextures } from './portrait-texture-budget.js';

// Only campus pedestrians use body-only clips and procedural faces. Keep the
// blink, faceDriver poses, their speech pairs and the numbered visemes. Three
// would otherwise pack all 108 expressions into a float texture at first draw.
const campusFace = new Set([
    'b_eye.eye_001','b_eye.eye_003','b_eye.eye_008',
    'b_brow.brow_001','b_brow.brow_002','b_brow.brow_003','b_brow.brow_013',
    'mouth_001','mouth_007','mouth_012','mouth_014','mouth_021','mouth_023',
    'mouth_025','mouth_026','mouth_031','mouth_032',
]);

export function selectCampusMorphs(json) {
    // Only modify the transient GLTF parser data. Authored morph animations
    // require their original channel layout, as do unknown face rigs.
    if (json.animations?.some(anim=>anim.channels.some(c=>c.target.path==='weights'))) return;
    for (const [index,mesh] of (json.meshes || []).entries()) {
        const names = mesh.extras?.targetNames;
        if (!names?.includes('b_eye.eye_001') || !names.includes('mouth_032')) continue;
        if (mesh.primitives.some(p=>p.targets?.length!==names.length)) continue;
        const instances = (json.nodes || []).filter(n=>n.mesh===index && n.weights);
        const keep = names.map((name,i)=>campusFace.has(name) || !!mesh.weights?.[i] || instances.some(n=>n.weights[i]));
        const selected = (_,i)=>keep[i];
        mesh.extras.targetNames = names.filter(selected);
        for (const p of mesh.primitives) p.targets = p.targets.filter(selected);
        if (mesh.weights) mesh.weights = mesh.weights.filter(selected);
        for (const n of instances) n.weights = n.weights.filter(selected);
    }
}

// Keep the last few fully prepared models around on a map jump. Evict only
// to make space for an incoming model, so a return visit reuses GPU programs
// and textures. The input is ordered by distance to the player.
export function streamResidents(sorted,time,load,release) {
    const nearby = sorted.slice(0,6).filter(a=>a.range<56);
    for (const a of nearby) a.lastNear = time;
    let pending = sorted.filter(a=>a.loading).length;
    let used = pending+sorted.filter(a=>a.ready).length;
    const spare = sorted.filter(a=>a.ready && !nearby.includes(a))
        .sort((a,b)=>a.lastNear-b.lastNear || b.range-a.range);
    for (const a of nearby) {
        if (pending>=2) break;
        if (a.ready || a.loading || a.retry>time) continue;
        if (used>=6) {
            if (!spare.length) break;
            release(spare.shift());
            used--;
        }
        load(a);
        pending++;
        used++;
    }
}

// Read only the PNG IHDR. Decoding a Blob straight to the target size lets
// the browser do the resize off the main thread. Resizing a decoded image
// can synchronously read back and resample the full 2K/4K surface in Chrome.
export function bitmapOptions(header,limit,flip=false) {
    const options = {premultiplyAlpha:'none',colorSpaceConversion:'none'};
    if (flip) options.imageOrientation = 'flipY';
    const view = new DataView(header);
    if (view.byteLength<24 || view.getUint32(0)!==0x89504e47 || view.getUint32(12)!==0x49484452) return options;
    const width = view.getUint32(16), height = view.getUint32(20);
    const scale = limit/Math.max(width,height);
    if (width && height && scale<1) {
        options.resizeWidth = Math.max(1,Math.round(width*scale));
        options.resizeHeight = Math.max(1,Math.round(height*scale));
        options.resizeQuality = 'high';
    }
    return options;
}

export function campusTextures(limit) {
    const canDecode = typeof createImageBitmap==='function';
    async function bitmap(url,flip) {
        const response = await fetch(url);
        if (!response.ok) throw new Error('Texture HTTP '+response.status);
        const blob = await response.blob();
        const header = await blob.slice(0,24).arrayBuffer();
        return createImageBitmap(blob,bitmapOptions(header,limit,flip));
    }
    // Keep GLTFLoader's sampler, texture cache and blob URL lifetime intact.
    function embedded(parser) {
        const loader = {
            isImageBitmapLoader:true,
            load(url,done,_progress,fail) { bitmap(url,false).then(done,fail); },
        };
        return {
            name:'CampusResident',
            beforeRoot() { selectCampusMorphs(parser.json); },
            loadTexture(index) {
                if (!canDecode) return null;
                const source = parser.json.textures[index].source;
                const image = parser.json.images?.[source];
                if (image?.mimeType!=='image/png' || image.bufferView==null) return null;
                return parser.loadTextureImage(index,source,loader);
            },
        };
    }
    // ImageBitmap ignores Texture.flipY, so orient the ramp during decode.
    async function external({url,kind}) {
        return new Texture(await bitmap(url,kind==='rampAdd'));
    }
    return {embedded,external:canDecode ? external : undefined};
}

// The first visible frame otherwise uploads every texture and mip chain at
// once. Keep a single shared frame budget, even with two concurrent loaders.
export function createUploadQueue(renderer) {
    const jobs = [];
    let frame = 0;
    function pump() {
        frame = 0;
        const start = performance.now();
        let pixels = 0;
        while (jobs.length) {
            const job = jobs[0];
            try {
                if (!job.current()) {
                    jobs.shift();
                    job.resolve(false);
                    continue;
                }
                const texture = job.textures.pop();
                if (texture) {
                    renderer.initTexture(texture);
                    pixels += (texture.image?.width || 1)*(texture.image?.height || 1);
                }
                if (!job.textures.length) {
                    jobs.shift();
                    job.resolve(true);
                }
            } catch (error) {
                jobs.shift();
                job.reject(error);
            }
            if (pixels>=1024*1024 || performance.now()-start>=3) break;
        }
        if (jobs.length) frame = requestAnimationFrame(pump);
    }
    return {
        upload(root,current) {
            return new Promise((resolve,reject)=>{
                const textures = [...collectSceneTextures(root)].filter(t=>!t.isRenderTargetTexture);
                jobs.push({textures,current,resolve,reject});
                if (!frame) frame = requestAnimationFrame(pump);
            });
        },
        dispose() {
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            for (const job of jobs.splice(0)) job.resolve(false);
        },
    };
}
