import { useState, useRef, useMemo, Suspense } from 'react';
import Box from '@mui/material/Box';
import Button from '@mui/material/Button';
import Card from '@mui/material/Card';
import CardActions from '@mui/material/CardActions';
import CardContent from '@mui/material/CardContent';
import Chip from '@mui/material/Chip';
import Grid from '@mui/material/Grid';
import Typography from '@mui/material/Typography';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html, OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import { MeshBasicNodeMaterial, WebGPURenderer } from 'three/webgpu';
import { length, smoothstep, uv, vec2, vec3, vec4 } from 'three/tsl';
import SectionTitle from '../atoms/SectionTitle';
import ProjectDialog from '../molecules/ProjectDialog';
import Character from '../models/Character';
import { CityScene, CITY_COLLIDERS, getGroundHeight } from '../models/SpiderCity';
import { projects } from '../../data/projects';
import { useLang } from '../../context/LangContext';
import type { Project } from '../../types/project';

const labels = {
  es: {
    title: 'Proyectos',
    subtitle: 'Explora SpiderCity con Esteban. Salta, esquiva edificios y colisiona con los proyectos',
    controls: 'W, A, S, D: Moverse | Espacio: Saltar | Mouse: Rotar cámara / Zoom',
    instructions: 'Camina por las calles (Espacio para saltar) y colisiona con los cubos para ver los proyectos',
  },
  en: {
    title: 'Projects',
    subtitle: 'Explore SpiderCity with Esteban. Jump, dodge buildings, and collide with projects',
    controls: 'W, A, S, D: Move | Space: Jump | Mouse: Rotate Camera / Zoom',
    instructions: 'Walk through streets (Space to jump) and collide with cubes to view projects',
  },
};

// Coordenadas accesibles sobre las calles de SpiderCity
const PROJECT_POSITIONS: [number, number, number][] = [
  [7, 0.9, -8],   // Proyecto 1 (Calle Norte)
  [7, 0.9, 8],    // Proyecto 2 (Calle Sur)
  [-7, 0.9, 8],   // Proyecto 3 (Calle Oeste - Sur)
  [-7, 0.9, -8],  // Proyecto 4 (Calle Oeste - Norte)
];
const BUILDING_BOUNDS = CITY_COLLIDERS
  .filter((collider) => collider.type === 'building')
  .map((collider) => new THREE.Box3(
    new THREE.Vector3(collider.minX, 0, collider.minZ),
    new THREE.Vector3(collider.maxX, collider.height, collider.maxZ),
  ));

/* ------------------------------------------------------------------ */
/*  Cámara cercana y controlable con el Mouse (OrbitControls)          */
/* ------------------------------------------------------------------ */
function PlayerCameraController({ targetRef }: { targetRef: { current: THREE.Vector3 } }) {
  const controlsRef = useRef<any>(null);
  const { camera } = useThree();
  const prevPos = useRef<THREE.Vector3 | null>(null);

  useFrame(() => {
    if (!controlsRef.current || !targetRef.current) return;
    const current = targetRef.current;
    const targetY = current.y + 0.9; // Nivel de enfoque (pecho/cabeza del personaje)

    // En el primer frame asegurar que la cámara y el target orbiten exactamente a Esteban
    if (!prevPos.current) {
      controlsRef.current.target.set(current.x, targetY, current.z);
      camera.position.set(current.x, current.y + 2.5, current.z + 5.0);
      controlsRef.current.update();
      keepCameraOutsideBuildings(camera, controlsRef.current.target);
      prevPos.current = new THREE.Vector3().copy(current);
      return;
    }

    // Desplazamiento del personaje en este frame
    const dx = current.x - prevPos.current.x;
    const dy = current.y - prevPos.current.y;
    const dz = current.z - prevPos.current.z;

    if (dx !== 0 || dy !== 0 || dz !== 0) {
      // Mover la cámara la misma distancia para mantener el ángulo elegido por el usuario con el mouse
      camera.position.x += dx;
      camera.position.y += dy;
      camera.position.z += dz;

      // Fijar el objetivo de rotación exactamente sobre el personaje
      controlsRef.current.target.set(current.x, targetY, current.z);
      controlsRef.current.update();

      prevPos.current.copy(current);
    }
    if (controlsRef.current) keepCameraOutsideBuildings(camera, controlsRef.current.target);
  });

  return (
    <OrbitControls
      ref={controlsRef}
      target={[targetRef.current.x, targetRef.current.y + 0.9, targetRef.current.z]}
      enablePan={false}
      minDistance={2.5}
      maxDistance={11}
      maxPolarAngle={Math.PI / 2.05}
      minPolarAngle={Math.PI / 8}
      rotateSpeed={0.7}
      zoomSpeed={0.8}
    />
  );
}

function keepCameraOutsideBuildings(camera: THREE.Camera, target: THREE.Vector3) {
  const offset = camera.position.clone().sub(target);
  const distance = offset.length();
  if (distance < 0.01) return;
  const ray = new THREE.Ray(target, offset.normalize());
  let nearest = distance;
  for (const box of BUILDING_BOUNDS) {
    const hit = ray.intersectBox(box, new THREE.Vector3());
    if (hit) nearest = Math.min(nearest, target.distanceTo(hit));
  }
  if (nearest < distance) {
    camera.position.copy(target).addScaledVector(ray.direction, Math.max(0.7, nearest - 0.35));
  }
}

function FirstPersonCameraController({ targetRef }: { targetRef: { current: THREE.Vector3 } }) {
  const { camera } = useThree();
  const controlsRef = useRef<any>(null);
  const direction = useRef(new THREE.Vector3(0, 0, -1));
  const initialized = useRef(false);

  useFrame(() => {
    if (!controlsRef.current) return;
    const position = targetRef.current;
    const eye = new THREE.Vector3(position.x, position.y + 1.5, position.z);

    if (!initialized.current) {
      camera.position.copy(eye);
      direction.current.set(0, 0, -1);
      controlsRef.current.target.copy(eye).add(direction.current);
      controlsRef.current.update();
      initialized.current = true;
      return;
    }

    // OrbitControls handles mouse drag. Recenter its camera at the player's eyes
    // after each update while retaining the direction selected by the user.
    camera.getWorldDirection(direction.current);
    camera.position.copy(eye);
    controlsRef.current.target.copy(eye).addScaledVector(direction.current, 1);
  });
  return (
    <OrbitControls
      ref={controlsRef}
      enablePan={false}
      enableZoom={false}
      minDistance={1}
      maxDistance={1}
      minPolarAngle={0.12}
      maxPolarAngle={Math.PI - 0.12}
      rotateSpeed={0.7}
    />
  );
}

const shadowVertexShader = `varying vec2 vUv; void main(){ vUv=uv; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0); }`;
const shadowFragmentShader = `
  varying vec2 vUv;
  void main(){
    vec2 p=(vUv-0.5)*2.0;
    float edge=1.0-smoothstep(0.18,1.0,length(p*vec2(0.82,1.0)));
    gl_FragColor=vec4(0.035,0.02,0.08,edge*0.48);
  }`;

function PlayerGroundShadow({ positionRef }: { positionRef: { current: THREE.Vector3 } }) {
  const { gl } = useThree();
  const shader = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: shadowVertexShader,
    fragmentShader: shadowFragmentShader,
    transparent: true,
    depthWrite: false,
  }), []);
  const tsl = useMemo(() => {
    const material = new MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
    const p = uv().sub(vec2(0.5, 0.5)).mul(vec2(2, 2));
    const alpha = smoothstep(0.18, 1, length(p.mul(vec2(0.82, 1)))).oneMinus().mul(0.48);
    material.colorNode = vec4(vec3(0.035, 0.02, 0.08), alpha);
    return material;
  }, []);
  const isWebGPU = 'isWebGPURenderer' in gl && Boolean((gl as THREE.WebGLRenderer & { isWebGPURenderer?: boolean }).isWebGPURenderer);
  const shadowRef = useRef<THREE.Mesh>(null);
  useFrame(() => {
    const player = positionRef.current;
    const floorY = getGroundHeight(player.x, player.z, player.y);
    shadowRef.current?.position.set(player.x, floorY + 0.012, player.z);
  });
  return (
    <mesh ref={shadowRef} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1}>
      <planeGeometry args={[2.4, 1.8]} />
      {isWebGPU ? <primitive object={tsl} attach="material" /> : <primitive object={shader} attach="material" />}
    </mesh>
  );
}

/* ------------------------------------------------------------------ */
/*  Cubo 3D Interactivo (Proyecto) con estilo Spider-Verse             */
/* ------------------------------------------------------------------ */
function ProjectCube({
  project,
  position,
  onSelect,
}: {
  project: Project;
  position: [number, number, number];
  onSelect: (p: Project) => void;
}) {
  const cubeRef = useRef<THREE.Group>(null);
  const [hovered, setHovered] = useState(false);

  useFrame((_, delta) => {
    if (!cubeRef.current) return;
    // Rotación continua
    cubeRef.current.rotation.y += delta * 1.5;
    cubeRef.current.rotation.x = Math.sin(Date.now() * 0.002) * 0.15;
    // Flotación arriba y abajo
    cubeRef.current.position.y = position[1] + Math.sin(Date.now() * 0.0035) * 0.25;
  });

  return (
    <group position={[position[0], 0, position[2]]}>
      {/* Baliza o anillo en el asfalto que marca la zona de colisión */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]}>
        <ringGeometry args={[1.4, 1.7, 32]} />
        <meshBasicMaterial color={project.color} transparent opacity={0.65} side={THREE.DoubleSide} />
      </mesh>

      {/* Cubo flotante */}
      <group
        ref={cubeRef}
        position={[0, position[1], 0]}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(project);
        }}
        onPointerOver={() => setHovered(true)}
        onPointerOut={() => setHovered(false)}
        scale={hovered ? 1.2 : 1.0}
      >
        <mesh castShadow receiveShadow>
          <boxGeometry args={[1.3, 1.3, 1.3]} />
          <meshStandardMaterial
            color={project.color}
            emissive={project.color}
            emissiveIntensity={hovered ? 0.7 : 0.25}
            roughness={0.2}
          />
        </mesh>
        {/* Contorno estilo tinta de historieta */}
        <mesh scale={[1.16, 1.16, 1.16]}>
          <boxGeometry args={[1.3, 1.3, 1.3]} />
          <meshBasicMaterial color="#16102e" side={THREE.BackSide} />
        </mesh>
      </group>

      {/* Rótulo flotante encima del cubo */}
      <Html position={[0, position[1] + 1.8, 0]} center distanceFactor={16} style={{ pointerEvents: 'none' }}>
        <div
          style={{
            background: 'rgba(22, 16, 46, 0.92)',
            border: `2px solid ${project.color}`,
            borderRadius: '10px',
            padding: '5px 12px',
            color: '#fff',
            fontFamily: '"Bangers", system-ui, sans-serif',
            fontSize: '15px',
            letterSpacing: '0.8px',
            whiteSpace: 'nowrap',
            boxShadow: `0 4px 15px ${project.color}66`,
            textAlign: 'center',
            userSelect: 'none',
          }}
        >
          {project.title}
          <div style={{ fontSize: '10px', color: '#ffd9a8', fontFamily: 'sans-serif', fontWeight: 600 }}>
            💥 ¡Colisiona aquí!
          </div>
        </div>
      </Html>
    </group>
  );
}

/* ------------------------------------------------------------------ */
/*  Detector de Colisiones Personaje <-> Cubos de Proyecto            */
/* ------------------------------------------------------------------ */
function CollisionSystem({
  characterPosRef,
  items,
  onCollide,
  paused,
}: {
  characterPosRef: React.MutableRefObject<THREE.Vector3>;
  items: Array<{ project: Project; position: [number, number, number] }>;
  onCollide: (p: Project) => void;
  paused: boolean;
}) {
  const lastCollidedId = useRef<number | null>(null);
  const cooldownRef = useRef(false);

  useFrame(() => {
    if (paused || cooldownRef.current || !characterPosRef.current) return;

    const charPos = characterPosRef.current;
    let nearProject: Project | null = null;

    for (const item of items) {
      const [bx, , bz] = item.position;
      const dx = charPos.x - bx;
      const dz = charPos.z - bz;
      const distance = Math.hypot(dx, dz);

      // Colisión cuando Esteban está a menos de 2.0 unidades del cubo
      if (distance < 2.0) {
        nearProject = item.project;
        break;
      }
    }

    if (nearProject) {
      if (lastCollidedId.current !== nearProject.id) {
        lastCollidedId.current = nearProject.id;
        cooldownRef.current = true;
        onCollide(nearProject);

        // Previene reaperturas inmediatas en bucle
        setTimeout(() => {
          cooldownRef.current = false;
        }, 1200);
      }
    } else {
      // Al alejarse del cubo se resetea para poder volver a activarlo
      lastCollidedId.current = null;
    }
  });

  return null;
}

/* ------------------------------------------------------------------ */
/*  Escena Completa 3D                                                 */
/* ------------------------------------------------------------------ */
function ProjectsScene({
  onSelect,
  dialogOpen,
  cameraMode,
}: {
  onSelect: (p: Project) => void;
  dialogOpen: boolean;
  cameraMode: 'first' | 'third';
}) {
  // Posición inicial de Esteban en la calle despejada entre los proyectos
  const initialPos: [number, number, number] = [6, 0, 0];
  const characterPosRef = useRef(new THREE.Vector3(...initialPos));

  const items = useMemo(() => {
    return projects.map((p, idx) => ({
      project: p,
      position: PROJECT_POSITIONS[idx % PROJECT_POSITIONS.length],
    }));
  }, []);

  return (
    <>
      {/* Escenario de SpiderCity con todos sus edificios, calles, coches y nubes */}
      <CityScene />

      {/* Cubos de proyectos distribuidos por la ciudad */}
      {items.map((item) => (
        <ProjectCube
          key={item.project.id}
          project={item.project}
          position={item.position}
          onSelect={onSelect}
        />
      ))}

      {/* Personaje 3D (Esteban) con física, gravedad, salto y colisión con edificios/vehículos */}
      <Suspense fallback={null}>
        <Character
          position={initialPos}
          scale={1.4}
          speed={5.8}
          paused={dialogOpen}
          positionRef={characterPosRef}
          bounds={{ minX: -36, maxX: 36, minZ: -36, maxZ: 36 }}
        />
      </Suspense>
      <PlayerGroundShadow positionRef={characterPosRef} />

      {/* Cámara en tercera persona cercana y orientable libremente con el Mouse */}
      {cameraMode === 'first'
        ? <FirstPersonCameraController targetRef={characterPosRef} />
        : <PlayerCameraController targetRef={characterPosRef} />}

      {/* Sistema de detección de colisión con los cubos de proyectos */}
      <CollisionSystem
        characterPosRef={characterPosRef}
        items={items}
        onCollide={onSelect}
        paused={dialogOpen}
      />
    </>
  );
}

/* ------------------------------------------------------------------ */
/*  Componente Principal de la Sección Proyectos                       */
/* ------------------------------------------------------------------ */
export default function Projects() {
  const { lang } = useLang();
  const [selected, setSelected] = useState<Project | null>(null);
  const [cameraMode, setCameraMode] = useState<'third' | 'first'>('third');
  const { title, subtitle, controls, instructions } = labels[lang];

  return (
    <Box
      id="proyectos"
      component="section"
      sx={{
        py: { xs: 6, md: 8 },
        px: 2,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        justifyContent: 'center',
      }}
    >
      <SectionTitle subtitle={subtitle}>{title}</SectionTitle>

      {/* 3D Canvas interactivo */}
      <Box
        sx={{
          width: '100%',
          maxWidth: 1100,
          height: { xs: 450, sm: 530, md: 600 },
          mt: 4,
          position: 'relative',
          borderRadius: 4,
          overflow: 'hidden',
          border: '2px solid rgba(255, 255, 255, 0.12)',
          boxShadow: '0 20px 50px rgba(0, 0, 0, 0.65)',
          background: '#ffd9a8',
          cursor: 'grab',
          '&:active': { cursor: 'grabbing' },
        }}
      >
        <Canvas
          shadows
          dpr={[1, 2]}
          gl={async (props) => {
            const { powerPreference, canvas, ...rendererProps } = props;
            const renderer = new WebGPURenderer({
              ...rendererProps,
              // Fiber and Three.js ship distinct OffscreenCanvas type declarations.
              canvas: canvas as HTMLCanvasElement | OffscreenCanvas,
              ...(powerPreference === 'default' || powerPreference === undefined ? {} : { powerPreference }),
              antialias: true,
            });
            await renderer.init();
            return renderer;
          }}
          camera={{ position: [7, 2.5, 4.8], fov: 46 }}
        >
          <ProjectsScene onSelect={setSelected} dialogOpen={!!selected} cameraMode={cameraMode} />
        </Canvas>

        <Button
          size="small"
          variant="contained"
          onClick={() => setCameraMode((mode) => mode === 'third' ? 'first' : 'third')}
          sx={{
            position: 'absolute', top: 14, right: 14, zIndex: 3,
            bgcolor: 'rgba(22, 16, 46, 0.92)', color: '#ffd23f',
            border: '1px solid rgba(255, 210, 63, 0.55)',
            fontFamily: '"Bangers", system-ui, sans-serif', letterSpacing: 0.6,
            '&:hover': { bgcolor: 'rgba(45, 32, 85, 0.96)' },
          }}
        >
          {lang === 'es'
            ? (cameraMode === 'third' ? 'Cámara: tercera persona' : 'Cámara: primera persona')
            : (cameraMode === 'third' ? 'Camera: third person' : 'Camera: first person')}
        </Button>

        {/* Banner flotante de instrucción dentro del Canvas */}
        <Box
          sx={{
            position: 'absolute',
            top: 14,
            left: '50%',
            transform: 'translateX(-50%)',
            bgcolor: 'rgba(22, 16, 46, 0.88)',
            backdropFilter: 'blur(6px)',
            border: '1px solid rgba(255, 210, 63, 0.4)',
            px: 2,
            py: 0.6,
            borderRadius: 3,
            color: '#ffd23f',
            fontFamily: '"Bangers", system-ui, sans-serif',
            letterSpacing: 0.8,
            fontSize: { xs: '0.82rem', sm: '0.95rem' },
            textAlign: 'center',
            pointerEvents: 'none',
            zIndex: 2,
          }}
        >
          🏙️ {instructions}
        </Box>
      </Box>
            {/* Pill indicador de controles */}
      <Box
        sx={{
          display: 'inline-flex',
          alignItems: 'center',
          gap: 1,
          mt: 2.5,
          px: 2.5,
          py: 0.8,
          borderRadius: 20,
          bgcolor: '#ffffff0d',
          border: '1px solid #ffffff20',
          fontSize: { xs: '0.78rem', sm: '0.88rem' },
          color: '#ffffffaa',
          userSelect: 'none',
          flexWrap: 'wrap',
          justifyContent: 'center',
        }}
      >
        <Box component="span" sx={{ color: '#ef4444', fontWeight: 700 }}>
          🎮 {lang === 'es' ? 'Controles:' : 'Controls:'}
        </Box>
        <span>{controls}</span>
      </Box>

      <Box sx={{ width: '100%', maxWidth: 1100, mt: { xs: 4, md: 5 } }}>
        <Typography
          component="h2"
          variant="h4"
          sx={{ color: '#ff0000', textAlign: 'center', mb: 3 }}
        >
          {lang === 'es' ? 'Explora los proyectos' : 'Explore the projects'}
        </Typography>
        <Grid container spacing={2.5}>
          {projects.map((project) => (
            <Grid key={project.id} size={{ xs: 12, sm: 6 }}>
              <Card
                component="article"
                sx={{
                  height: '100%',
                  display: 'flex',
                  flexDirection: 'column',
                  bgcolor: '#101014',
                  color: '#fff',
                  border: `1px solid ${project.color}66`,
                  borderRadius: 3,
                  transition: 'transform 180ms ease, box-shadow 180ms ease',
                  '&:hover': {
                    transform: 'translateY(-4px)',
                    boxShadow: `0 12px 28px ${project.color}24`,
                  },
                }}
              >
                <CardContent sx={{ flexGrow: 1, p: { xs: 2.5, sm: 3 } }}>
                  <Typography component="h3" variant="h5" sx={{ color: project.color, mb: 1 }}>
                    {project.title}
                  </Typography>
                  <Typography sx={{ color: '#e2e8f0', lineHeight: 1.7, mb: 2.5 }}>
                    {project.description}
                  </Typography>
                  <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 0.8 }}>
                    {project.tech.map((technology) => (
                      <Chip
                        key={technology}
                        label={technology}
                        size="small"
                        sx={{
                          color: '#f8fafc',
                          bgcolor: `${project.color}20`,
                          border: `1px solid ${project.color}66`,
                        }}
                      />
                    ))}
                  </Box>
                </CardContent>
                {project.link && (
                  <CardActions sx={{ px: 3, pb: 2.5, pt: 0 }}>
                    <Button
                      href={project.link}
                      target="_blank"
                      rel="noopener noreferrer"
                      sx={{ color: project.color, px: 0 }}
                    >
                      {lang === 'es' ? 'Ver proyecto' : 'View project'}
                    </Button>
                  </CardActions>
                )}
              </Card>
            </Grid>
          ))}
        </Grid>
      </Box>


      {/* Dialog modal que se abre automáticamente por colisión */}
      <ProjectDialog project={selected} onClose={() => setSelected(null)} />
    </Box>
  );
}
