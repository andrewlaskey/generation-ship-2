import React, { useEffect, useRef, useState } from 'react';
import { GameBoard } from '@/modules/GameBoard';
import { HandItem } from '@/modules/PlayerHand';
import { ThreeBoardCameraView, ThreeBoardRenderer } from '@/modules/Three/ThreeBoardRenderer';
import {
  ThreeBoardContentFactory,
  ThreeBoardGlyphFactory,
  ThreeBoardModelFactory,
} from '@/modules/Three/ThreeBoardContent';
import { useModels } from '@/react/hooks/Models';
import { useTextures } from '@/react/hooks/Textures';
import { GridCell } from '../GameView';
import styles from './GameBoard3D.module.scss';

export type Board3DMode = 'models' | 'glyphs';

interface GameBoard3DProps {
  mode: Board3DMode;
  gameBoard: GameBoard;
  handleCellClick: (x: number, y: number) => void;
  selectedHandItem?: HandItem | null;
  selectedGridCell?: GridCell | null;
  forceUpdate?: number;
  onError?: () => void;
}

// Shared across mounts so switching modes (or popping into the FPV view and back)
// keeps the player's camera angle
let savedView: ThreeBoardCameraView | null = null;

interface BoardCanvasProps extends Omit<GameBoard3DProps, 'mode'> {
  createFactory: () => ThreeBoardContentFactory;
}

const BoardCanvas: React.FC<BoardCanvasProps> = ({
  createFactory,
  gameBoard,
  handleCellClick,
  selectedHandItem,
  selectedGridCell,
  onError,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const rendererRef = useRef<ThreeBoardRenderer | null>(null);
  const clickRef = useRef(handleCellClick);
  const [isReady, setIsReady] = useState(false);

  clickRef.current = handleCellClick;

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    let renderer: ThreeBoardRenderer;

    try {
      renderer = new ThreeBoardRenderer(containerRef.current, {
        boardSize: gameBoard.size,
        factory: createFactory(),
        onCellClick: (x, y) => clickRef.current(x, y),
        initialView: savedView,
      });
    } catch (e) {
      console.error('Failed to start 3D board', e);
      onError?.();
      return;
    }

    rendererRef.current = renderer;
    setIsReady(true);

    return () => {
      savedView = renderer.getView();
      renderer.dispose();
      rendererRef.current = null;
    };
  }, [gameBoard]);

  // The game board is mutated in place, so check it against the scene on every render.
  // The renderer only rebuilds cells that actually changed.
  useEffect(() => {
    rendererRef.current?.sync(gameBoard, selectedGridCell ?? null, selectedHandItem ?? null);
  });

  return (
    <div className={styles.boardWrap} ref={containerRef}>
      {isReady && (
        <button
          className={`button ${styles.resetView}`}
          onClick={() => rendererRef.current?.resetView()}
          title="Reset camera"
          aria-label="Reset camera"
        >
          ⟲
        </button>
      )}
    </div>
  );
};

const BoardStatus: React.FC<{ message: string }> = ({ message }) => (
  <div className={styles.boardWrap}>
    <div className={styles.status}>{message}</div>
  </div>
);

const ModelBoard: React.FC<Omit<GameBoard3DProps, 'mode'>> = props => {
  const { modelLibrary, loading: modelsLoading } = useModels();
  const { textureLibrary, loading: texturesLoading } = useTextures();

  if (modelsLoading || texturesLoading) {
    return <BoardStatus message="Loading models..." />;
  }

  if (!modelLibrary?.hasLoadedModels || !textureLibrary?.hasLoadedTextures) {
    return <BoardStatus message="Could not load models" />;
  }

  return (
    <BoardCanvas
      {...props}
      createFactory={() => new ThreeBoardModelFactory(modelLibrary, textureLibrary)}
    />
  );
};

const GlyphBoard: React.FC<Omit<GameBoard3DProps, 'mode'>> = props => {
  const [fontsReady, setFontsReady] = useState(false);

  // Glyph textures are drawn once, so wait for VT323 before drawing them
  useEffect(() => {
    let isMounted = true;

    document.fonts.ready.then(() => {
      if (isMounted) setFontsReady(true);
    });

    return () => {
      isMounted = false;
    };
  }, []);

  if (!fontsReady) {
    return <BoardStatus message="Loading..." />;
  }

  return <BoardCanvas {...props} createFactory={() => new ThreeBoardGlyphFactory()} />;
};

const GameBoard3D: React.FC<GameBoard3DProps> = ({ mode, ...props }) => {
  return mode === 'models' ? <ModelBoard {...props} /> : <GlyphBoard {...props} />;
};

export default GameBoard3D;
