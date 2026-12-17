import { buildWalkSpace } from './scene-collision.js';
import { buildEntranceSpace } from './exploration-entrance.js';
import { buildCourtyardSpace } from './exploration-courtyard-space.js';
import { eyeHeight } from './exploration-scene-space.js';
import { buildCampusBridge, hallPlacement } from './exploration-campus-bridge.js';
import { buildCampusRoof, campusRoofPose } from './exploration-campus-roof.js';
import { completeHall } from './exploration-campus-hall.js';
import { trimCampusPart } from './exploration-campus-parts.js';
import { createLandscape, stairEdge } from './exploration-campus-landscape.js';

// One unit per metre. The courtyard floor sits below the main paths.
export const placements = {
    toschool:{x:0,y:0,z:0,yaw:0},
    courtyard:{x:1,y:-1.83,z:-108,yaw:-Math.PI/2},
    ground:{x:-182,y:3,z:-87,yaw:Math.PI},
    schoolgarden:{x:100,y:3,z:-115,yaw:0},
    rooftop:campusRoofPose,
    hallexterior:hallPlacement,
};
export const campusSceneId = key => 'env_3d_adv_'+key+'-00-00-noon';
const sin = Math.sin(hallPlacement.yaw), cos = Math.cos(hallPlacement.yaw);
const clamp = t => Math.max(0,Math.min(1,t));
// The bowl has three flights and two flat landings. Interpolate the
// nosings of the real steps so walking the stairs doesn't shake the view.
function courtStairs(distance) {
    return -1.83 + 2*clamp((distance-19.06)/3.90)
        + 2*clamp((distance-24.54)/3.91) + .83*clamp((distance-30.19)/1.53);
}

function frontSteps(x,z,gate) {
    if (x<-46) return z<-43 ? 3 : null;
    const edge = stairEdge(x);
    if (z<=edge) return 3;
    if (z>=-30) return gate.clear(x,z) ? 0 : null;
    if (x < -3.43 || x>22 || (z>-34 && x>12.28) || (z>-31 && x>7)) return null;
    // Twelve 25 cm risers. The outer edge of the curved stairway is
    // shorter. Cross each riser at half its height for a smooth ascent.
    const run = 7.87-.03*x;
    return 3*clamp(1-(z-edge-.31)/run);
}

// All individual spaces use their own local colliders. World height is at
// the feet, including on the stairs and on the sloping bridge deck.
export function buildCampusSpace({gate,bowl,ring,field,garden,hall,roof,bridge,trunks}) {
    function floor(x,z,previous) {
        // A blocked railing or arch must not fall through to the lawn.
        const crossing = bridge.sample(x,z);
        if (crossing !== undefined) return crossing;
        const hx = x-hallPlacement.x, hz = z-hallPlacement.z;
        const u = hx*cos-hz*sin, v = hx*sin+hz*cos;
        if (u>=-54 && u<=74 && v>=-132 && v<=15 && v<=u+36) {
            if (Math.hypot(u,v+69.66)<41.56) return null;
            return hall.clear(u,v) ? 7 : null;
        }
        if (z>=-.98) return gate.clear(x,z) ? 0 : null;
        if (x>=-69.8 && x<=-46.8 && z>-43) return null;
        if (x>29 && z>=(x>38.7 && x<60.3 ? -56.3 : -52.3)) return null;
        if (z>-51 && x>-66) return frontSteps(x,z,gate);
        if (x<-310 || x>163 || z<-151 || z>-26) return null;
        if (x>=-67.8 && x<=-44.2 && z>=-95.2 && z<=-60.3) return null;
        if (trunks.some(([a,b,r]) => (a-x)**2+(b-z)**2 < (r+.26)**2)) return null;
        const dx = x-1, dz = z+108, r = Math.hypot(dx,dz);
        if (r < 47) {
            // Four diagonal flights interrupt the rim of the original bowl.
            if (r>=18.3 && Math.abs(Math.abs(dx)-Math.abs(dz))<6.5) {
                const along = (Math.abs(dx)+Math.abs(dz))*Math.SQRT1_2;
                return courtStairs(along);
            }
            if (r<=19.25) return bowl.clear(dz,-dx) ? -1.83 : null;
            return r>=34 && ring.clear(dz,-dx) ? 3 : null;
        }
        if (x<-66) return field.clear(-182-x,-87-z) ? 3 : null;
        if (x>=61) {
            const level = roof.sample(x,z,previous);
            if (level !== undefined) return level;
            // The classroom blocks have one-sided facades, so prevent
            // landing inside them from above or entering their open backs.
            if (x>134.5 || x>=80.3 && x<=91.5 && (z>=-131.5 && z<=-102.6 || z>=-85 && z<=-56)
                || x>=103.5 && x<=125.4 && (z<=-130 || z>=-59.4)
                || x>131.4 && z>=-109 && z<-78.8) return null;
            if (!garden.clear(x-100,z+115)) return null;
        }
        return 3;
    }
    function sample(x,z,previous) {
        const y = floor(x,z,previous);
        if (y == null || (previous != null && Math.abs(y-previous)>.35)) return null;
        return y;
    }
    const spawns = {
        toschool:{...gate.spawn,pitch:.015},
        courtyard:{x:-13,y:-1.83+eyeHeight,z:-108,yaw:Math.PI/2,pitch:.02},
        ground:{x:-187,y:3+eyeHeight,z:-49,yaw:.46,pitch:0},
        schoolgarden:{x:112.9,y:3+eyeHeight,z:-112.1,yaw:-1,pitch:0},
        rooftop:{...roof.spawn,y:roof.spawn.y+eyeHeight},
        hallexterior:{x:hallPlacement.x+9*sin,y:7+eyeHeight,z:hallPlacement.z+9*cos,yaw:-hallPlacement.yaw,pitch:.13},
    };
    return {spawn:spawns.toschool,spawns,sample};
}

export function assembleCampus(parts,colliders) {
    for (const [key,part] of Object.entries(parts)) trimCampusPart(key,part);
    completeHall(parts.hallexterior);
    const shapes = key => colliders[campusSceneId(key)] || [];
    const walk = (key,y=0) => buildWalkSpace(parts[key],campusSceneId(key),shapes(key),true,y,true);
    const gate = buildEntranceSpace(parts.toschool,campusSceneId('toschool'),shapes('toschool'),[-105,65]);
    const bowl = buildCourtyardSpace(parts.courtyard,shapes('courtyard'));
    const ring = walk('courtyard',4.83), field = walk('ground'), garden = walk('schoolgarden'), hall = walk('hallexterior');
    const roof = buildCampusRoof(parts.rooftop,parts.schoolgarden,shapes('rooftop'));
    const bridge = buildCampusBridge(parts.courtyard);
    const landscape = createLandscape(parts,hallPlacement);
    const space = buildCampusSpace({gate,bowl,ring,field,garden,hall,roof,bridge,trunks:landscape.trunks});
    return {space,connections:[bridge.root,landscape.root],dispose(){ bridge.dispose(); landscape.dispose(); }};
}
