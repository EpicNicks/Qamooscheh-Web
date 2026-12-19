import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import type { Rive, ViewModelInstance } from "@rive-app/canvas";
import { useMediaQuery } from "../../../hooks/useMediaQuery";
import {
  BUD_SCALE,
  LeafArtboard,
  VINE_AMPLITUDE,
  VINE_MARGIN_X,
  VINE_MARGIN_Y,
  VINE_PX_PER_UNIT,
  type LeafPose,
  type VinePose,
  type VineShape,
} from "./parsleyArt";
import { settle, skipToEnd, useParsleyFiles, type ParsleyFile, type ParsleyState, type RiveModule } from "./riveParsley";
import styles from "./Parsley.module.css";

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

/** The loaded files, shared by every leaf and vine under it, so the road asks once. */
const ParsleyContext = createContext<ParsleyState>("loading");

export function ParsleyProvider({ children }: { children: ReactNode }) {
  return <ParsleyContext.Provider value={useParsleyFiles()}>{children}</ParsleyContext.Provider>;
}

/**
 * The leaf of the node centred on (`centreX`, `centreY`), `height` tall when
 * open, in the road's px. The art is centred on the node in both poses: the
 * closed bud sits high in its artboard and the open leaf hangs below it, so
 * opening slides the one to the other while the bud's enlargement eases off.
 * Decoration only, under every node.
 */
export function ParsleyLeaf({ pose, height, centreX, centreY, stowed = false }: { pose: LeafPose; height: number; centreX: number; centreY: number; stowed?: boolean }) {
  const unit = height / LeafArtboard.HEIGHT;
  const size = unit * LeafArtboard.SIZE;
  const closed = pose === "closed";
  const style: CSSProperties = {
    left: centreX - unit * LeafArtboard.STEM_X,
    top: centreY - unit * LeafArtboard.LEAF_CENTRE_Y,
    width: size,
    height: size,
    // Scaled about the bud, which the shift puts on the node's centre.
    transformOrigin: `${unit * LeafArtboard.STEM_X}px ${unit * LeafArtboard.BUD_CENTRE_Y}px`,
    transform: closed ? `translateY(${unit * (LeafArtboard.LEAF_CENTRE_Y - LeafArtboard.BUD_CENTRE_Y)}px) scale(${BUD_SCALE})` : "none",
  };
  return (
    <div className={[styles.art, styles.leaf, stowed && styles.stowed].filter(Boolean).join(" ")} style={style} aria-hidden="true">
      <Art kind="leaf" pose={pose} />
    </div>
  );
}

/** A vine from (`x`, `y`) running `length` down, ending `endOffsetX` to the side, in the road's px. */
export function DownVine({ pose, x, y, length, endOffsetX = 0 }: { pose: VinePose; x: number; y: number; length: number; endOffsetX?: number }) {
  const boxLeft = Math.min(x, x + endOffsetX) - VINE_MARGIN_X;
  const shape: VineShape = { startX: x - boxLeft, startY: VINE_MARGIN_Y, length, endOffsetX };
  const style: CSSProperties = {
    left: boxLeft,
    top: y - VINE_MARGIN_Y,
    width: Math.max(x, x + endOffsetX) - boxLeft + VINE_MARGIN_X,
    height: length + VINE_MARGIN_Y * 2,
  };
  return (
    <div className={styles.art} style={style} aria-hidden="true">
      <Art kind="vine" pose={pose} shape={shape} />
    </div>
  );
}

/** A vine from (`fromX`, `y`) level to `toX`. The art only grows downwards, so this is a downward one turned a quarter turn about its middle. */
export function SideVine({ pose, fromX, toX, y }: { pose: VinePose; fromX: number; toX: number; y: number }) {
  const length = Math.abs(toX - fromX);
  const width = VINE_MARGIN_X * 2;
  const height = length + VINE_MARGIN_Y * 2;
  const style: CSSProperties = {
    left: (fromX + toX) / 2 - width / 2,
    top: y - height / 2,
    width,
    height,
    transform: `rotate(${toX > fromX ? -90 : 90}deg)`,
  };
  return (
    <div className={styles.art} style={style} aria-hidden="true">
      <Art kind="vine" pose={pose} shape={{ startX: VINE_MARGIN_X, startY: VINE_MARGIN_Y, length, endOffsetX: 0 }} />
    </div>
  );
}

type ArtProps = { kind: "leaf"; pose: LeafPose; shape?: undefined } | { kind: "vine"; pose: VinePose; shape: VineShape };

/** Rive when it loaded, flat shapes when it didn't, nothing while it loads or while the box is far off screen. */
function Art(props: ArtProps) {
  const files = useContext(ParsleyContext);
  const ref = useRef<HTMLDivElement>(null);
  const near = useNearScreen(ref);
  return (
    <div ref={ref} className={styles.fill}>
      {files === "failed" ? <StaticArt {...props} /> : files !== "loading" && near ? <RiveArt {...props} rive={files.rive} file={props.kind === "leaf" ? files.leaf : files.vine} /> : null}
    </div>
  );
}

/**
 * Whether the box is on or near the screen: a unit's road draws every leaf
 * at once, and each Rive view has its own canvas and frame loop.
 */
function useNearScreen(ref: React.RefObject<HTMLElement | null>): boolean {
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => setNear(entry.isIntersecting), { rootMargin: "15% 0px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref]);
  return near;
}

function RiveArt(props: ArtProps & { rive: RiveModule; file: ParsleyFile }) {
  // Going back to resting needs a fresh instance: the leaf has no way to close again.
  const [generation, setGeneration] = useState(0);
  return <RiveInstance key={generation} {...props} onStartOver={() => setGeneration((g) => g + 1)} />;
}

/**
 * One instance of the file, resting in its idle loop until its trigger is
 * fired. A pose already past the change (open, grown) when the view is made
 * is skipped to its end instead of replayed.
 */
function RiveInstance({ kind, pose, shape, rive: module, file, onStartOver }: ArtProps & { rive: RiveModule; file: ParsleyFile; onStartOver: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [instance, setInstance] = useState<Rive | null>(null);
  // The instance the trigger was fired on: under StrictMode an instance is made, torn down and made again.
  const fired = useRef<Rive | null>(null);
  const reduced = useMediaQuery(REDUCED_MOTION);
  const resting = pose === "closed" || pose === "idle";
  const finished = pose === "open" || pose === "grown";
  const trigger = kind === "leaf" ? "open" : "grow";
  // A closed bud is shown enlarged (ParsleyLeaf), so it is drawn at that resolution to stay sharp.
  const sharpness = kind === "leaf" && pose === "closed" ? BUD_SCALE : 1;
  const sharpnessRef = useRef(sharpness);
  const fitRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let live = true;
    let ready = false;
    // From the canvas's own box, not its rectangle on screen, which a side vine's quarter turn or a bud's
    // enlargement would distort.
    const fit = () => {
      const ratio = (window.devicePixelRatio || 1) * sharpnessRef.current;
      canvas.width = Math.max(1, Math.round(canvas.offsetWidth * ratio));
      canvas.height = Math.max(1, Math.round(canvas.offsetHeight * ratio));
      r.devicePixelRatioUsed = ratio;
      r.resizeToCanvas();
    };
    const r = new module.Rive({
      canvas,
      riveFile: file.file,
      stateMachine: file.stateMachine,
      autoplay: !reduced,
      autoBind: true,
      // Both files react to pointers; the road's nodes take every tap instead.
      shouldDisableRiveListeners: true,
      layout:
        kind === "leaf"
          ? new module.Layout({ fit: module.Fit.Contain })
          : // The artboard takes the box's size, so the shape is in the box's own coordinates.
            new module.Layout({ fit: module.Fit.Layout, layoutScaleFactor: VINE_PX_PER_UNIT }),
      onLoad: () => {
        // A load that lands after this instance was torn down must not touch it.
        if (!live) return;
        ready = true;
        fitRef.current = fit;
        fit();
        setInstance(r);
      },
    });
    const observer = new ResizeObserver(() => {
      if (live && ready) fit();
    });
    observer.observe(canvas);
    return () => {
      live = false;
      fitRef.current = null;
      observer.disconnect();
      setInstance((current) => (current === r ? null : current));
      r.cleanup();
    };
    // The instance is made once; poses and shapes reach it through the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    sharpnessRef.current = sharpness;
    fitRef.current?.();
  }, [sharpness, instance]);

  // Before the trigger below, so a vine already grown is skipped to its end with its own shape.
  const shapeKey = shape ? `${shape.startX},${shape.startY},${shape.length},${shape.endOffsetX}` : "";
  useLayoutEffect(() => {
    const vm = instance?.viewModelInstance;
    if (!instance || !vm || !shape) return;
    setNumber(vm, "startX", shape.startX / VINE_PX_PER_UNIT);
    setNumber(vm, "startY", shape.startY / VINE_PX_PER_UNIT);
    setNumber(vm, "length", shape.length / VINE_PX_PER_UNIT);
    setNumber(vm, "endOffsetX", shape.endOffsetX / VINE_PX_PER_UNIT);
    setNumber(vm, "amplitude", VINE_AMPLITUDE);
    if (reduced) instance.drawFrame();
    // shapeKey stands for shape.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [instance, shapeKey, reduced]);

  useLayoutEffect(() => {
    if (!instance) return;
    const vm = instance.viewModelInstance;
    if (resting) {
      if (fired.current === instance) onStartOver();
      else if (reduced) instance.drawFrame();
      return;
    }
    if (fired.current === instance) return;
    fired.current = instance;
    if (finished || reduced) {
      // An already open leaf is skipped to its end without the burst that goes with opening.
      const particles = kind === "leaf" ? vm?.boolean("particles") : null;
      if (particles) particles.value = false;
      vm?.trigger(trigger)?.trigger();
      skipToEnd(instance);
      if (particles) particles.value = true;
    } else {
      settle(instance);
      vm?.trigger(trigger)?.trigger();
    }
  }, [instance, resting, finished, reduced, kind, trigger, onStartOver]);

  return <canvas ref={canvasRef} className={styles.canvas} />;
}

function setNumber(vm: ViewModelInstance, name: string, value: number) {
  const property = vm.number(name);
  if (property) property.value = value;
}

/** Flat shapes in the same places as the Rive art, with nothing moving. */
function StaticArt({ kind, pose, shape }: ArtProps) {
  if (kind === "leaf") {
    return (
      <svg className={styles.static} viewBox={`0 0 ${LeafArtboard.SIZE} ${LeafArtboard.SIZE}`}>
        {pose === "closed" ? (
          <circle cx={LeafArtboard.STEM_X} cy={LeafArtboard.BUD_CENTRE_Y} r={38} />
        ) : (
          <ellipse cx={LeafArtboard.STEM_X} cy={232} rx={85} ry={120} />
        )}
      </svg>
    );
  }
  const { startX, startY, length, endOffsetX } = shape;
  return (
    <svg className={styles.static}>
      {pose === "idle" ? (
        <circle cx={startX} cy={startY} r={3} />
      ) : (
        <line x1={startX} y1={startY} x2={startX + endOffsetX} y2={startY + length} />
      )}
    </svg>
  );
}
