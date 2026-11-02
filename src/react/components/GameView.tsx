import React, { useState } from 'react';
import { GameManager, GameState } from '@/modules/GameManager';
import Scoreboard from './Scoreboard/Scoreboard';
import PlayerControls from './PlayerControls/PlayerControls';
import { ViewTypes } from '../App';
import GameBoardGrid from './GameBoardGrid/GameBoardGrid';
import { Tile } from '@/modules/Tile';
import { HandItem } from '@/modules/PlayerHand';
import { UserScoreHistory } from '@/modules/UserScoreHistory';
import EndGameRecap from './EndGameRecap';
import ThreeDView from './ThreedView';
import AboutModal from './AboutModal';
import GameBoard3D from './GameBoard3D/GameBoard3D';

export type BoardViewOption = 'flat' | '3d' | 'glyph';

const BOARD_VIEW_STORAGE_KEY = 'boardView';
const BOARD_VIEW_ORDER: BoardViewOption[] = ['flat', '3d', 'glyph'];
// IcoMoon icons: map = classic grid, earth = 3D models, sphere = 3D glyphs
const BOARD_VIEW_ICONS: Record<BoardViewOption, React.ReactNode> = {
  flat: (
    <svg id="icon-map" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M0 6l10-4v24l-10 4z"></path>
      <path d="M12 1l10 6v23l-10-5z"></path>
      <path d="M24 7l8-6v24l-8 6z"></path>
    </svg>
  ),
  '3d': (
    <svg id="icon-earth" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M16 0c-8.837 0-16 7.163-16 16s7.163 16 16 16 16-7.163 16-16-7.163-16-16-16zM16 30c-1.967 0-3.84-0.407-5.538-1.139l7.286-8.197c0.163-0.183 0.253-0.419 0.253-0.664v-3c0-0.552-0.448-1-1-1-3.531 0-7.256-3.671-7.293-3.707-0.188-0.188-0.442-0.293-0.707-0.293h-4c-0.552 0-1 0.448-1 1v6c0 0.379 0.214 0.725 0.553 0.894l3.447 1.724v5.871c-3.627-2.53-6-6.732-6-11.489 0-2.147 0.484-4.181 1.348-6h3.652c0.265 0 0.52-0.105 0.707-0.293l4-4c0.188-0.188 0.293-0.442 0.293-0.707v-2.419c1.268-0.377 2.61-0.581 4-0.581 2.2 0 4.281 0.508 6.134 1.412-0.13 0.109-0.256 0.224-0.376 0.345-1.133 1.133-1.757 2.64-1.757 4.243s0.624 3.109 1.757 4.243c1.139 1.139 2.663 1.758 4.239 1.758 0.099 0 0.198-0.002 0.297-0.007 0.432 1.619 1.211 5.833-0.263 11.635-0.014 0.055-0.022 0.109-0.026 0.163-2.541 2.596-6.084 4.208-10.004 4.208z"></path>
    </svg>
  ),
  glyph: (
    <svg id="icon-sphere" viewBox="0 0 32 32" aria-hidden="true">
      <path d="M15 2c-8.284 0-15 6.716-15 15s6.716 15 15 15c8.284 0 15-6.716 15-15s-6.716-15-15-15zM23.487 22c0.268-1.264 0.437-2.606 0.492-4h3.983c-0.104 1.381-0.426 2.722-0.959 4h-3.516zM6.513 12c-0.268 1.264-0.437 2.606-0.492 4h-3.983c0.104-1.381 0.426-2.722 0.959-4h3.516zM21.439 12c0.3 1.28 0.481 2.62 0.54 4h-5.979v-4h5.439zM16 10v-5.854c0.456 0.133 0.908 0.355 1.351 0.668 0.831 0.586 1.625 1.488 2.298 2.609 0.465 0.775 0.867 1.638 1.203 2.578h-4.852zM10.351 7.422c0.673-1.121 1.467-2.023 2.298-2.609 0.443-0.313 0.895-0.535 1.351-0.668v5.854h-4.852c0.336-0.94 0.738-1.803 1.203-2.578zM14 12v4h-5.979c0.059-1.38 0.24-2.72 0.54-4h5.439zM2.997 22c-0.533-1.278-0.854-2.619-0.959-4h3.983c0.055 1.394 0.224 2.736 0.492 4h-3.516zM8.021 18h5.979v4h-5.439c-0.3-1.28-0.481-2.62-0.54-4zM14 24v5.854c-0.456-0.133-0.908-0.355-1.351-0.668-0.831-0.586-1.625-1.488-2.298-2.609-0.465-0.775-0.867-1.638-1.203-2.578h4.852zM19.649 26.578c-0.673 1.121-1.467 2.023-2.298 2.609-0.443 0.312-0.895 0.535-1.351 0.668v-5.854h4.852c-0.336 0.94-0.738 1.802-1.203 2.578zM16 22v-4h5.979c-0.059 1.38-0.24 2.72-0.54 4h-5.439zM23.98 16c-0.055-1.394-0.224-2.736-0.492-4h3.516c0.533 1.278 0.855 2.619 0.959 4h-3.983zM25.958 10h-2.997c-0.582-1.836-1.387-3.447-2.354-4.732 1.329 0.636 2.533 1.488 3.585 2.54 0.671 0.671 1.261 1.404 1.766 2.192zM5.808 7.808c1.052-1.052 2.256-1.904 3.585-2.54-0.967 1.285-1.771 2.896-2.354 4.732h-2.997c0.504-0.788 1.094-1.521 1.766-2.192zM4.042 24h2.997c0.583 1.836 1.387 3.447 2.354 4.732-1.329-0.636-2.533-1.488-3.585-2.54-0.671-0.671-1.261-1.404-1.766-2.192zM24.192 26.192c-1.052 1.052-2.256 1.904-3.585 2.54 0.967-1.285 1.771-2.896 2.354-4.732h2.997c-0.504 0.788-1.094 1.521-1.766 2.192z"></path>
    </svg>
  ),
};
const BOARD_VIEW_TITLES: Record<BoardViewOption, string> = {
  flat: 'Board view: classic',
  '3d': 'Board view: 3D models',
  glyph: 'Board view: 3D glyphs',
};

const loadBoardView = (): BoardViewOption => {
  try {
    const saved = window.localStorage.getItem(BOARD_VIEW_STORAGE_KEY);
    if (saved && BOARD_VIEW_ORDER.includes(saved as BoardViewOption)) {
      return saved as BoardViewOption;
    }
  } catch {
    // Storage can be unavailable (private mode etc.); fall back to the default
  }
  return 'flat';
};

const saveBoardView = (view: BoardViewOption) => {
  try {
    window.localStorage.setItem(BOARD_VIEW_STORAGE_KEY, view);
  } catch {
    // Not critical if this doesn't persist
  }
};

export type ControlViewOption = 'default' | 'inspect' | '3d' | 'graph';
export interface GridCell {
  x: number;
  y: number;
}
interface GameViewProps {
  gameManager: GameManager;
  onSwitchView: (view: ViewTypes, newGame: boolean) => void;
  userScoreHistory?: UserScoreHistory;
  gameType: 'daily' | 'custom' | 'mini';
}

const GameView: React.FC<GameViewProps> = ({
  gameManager,
  onSwitchView,
  userScoreHistory,
  gameType,
}) => {
  const [showHelp, setShowHelp] = useState(false);
  const [activeTool, setActiveTool] = useState<ControlViewOption>('default');
  const [selectedGridCell, setSelectedGridCell] = useState<GridCell | null>(null);
  const [selectedHandItem, setSelectedHandItem] = useState<HandItem | null>(null);
  const [inspectTile, setInspectTile] = useState<Tile | null>(null);
  const [showPlayerActions, setShowPlayerActions] = useState(false);
  const [gameState, setGameState] = useState<GameState>(gameManager.state);
  const [forceUpdate, setForceUpdate] = useState(0);
  const [boardView, setBoardView] = useState<BoardViewOption>(loadBoardView);

  const ecoScore = gameManager.getPlayerScore('ecology');
  const popScore = gameManager.getPlayerScore('population');

  const resetSelected = () => {
    if (selectedGridCell) {
      gameManager.removeBoardHighlight(selectedGridCell.x, selectedGridCell.y);
    }
    setSelectedHandItem(null);
    setShowPlayerActions(false);
    setSelectedGridCell(null);
  };

  const handleOpenHelp = () => {
    setShowHelp(true);
  };

  const handleCloseHelp = () => {
    setShowHelp(false);
  };

  const changeBoardView = (view: BoardViewOption) => {
    setBoardView(view);
    saveBoardView(view);
  };

  const handleBoardViewClick = () => {
    const next = (BOARD_VIEW_ORDER.indexOf(boardView) + 1) % BOARD_VIEW_ORDER.length;
    changeBoardView(BOARD_VIEW_ORDER[next]);
  };

  const handleQuit = () => {
    onSwitchView('menu', false);
  };

  const handleToolChangeClick = (newTool: ControlViewOption) => {
    resetSelected();
    setActiveTool(prev => {
      if (prev === newTool) {
        return 'default';
      }

      return newTool;
    });
  };

  const handleCellClick = (x: number, y: number) => {
    if (activeTool === 'inspect') {
      if (selectedGridCell) {
        gameManager.removeBoardHighlight(selectedGridCell.x, selectedGridCell.y);
      }

      const space = gameManager.gameBoard.getSpace(x, y);

      if (space) {
        // console.log(this.gameManager.gameBoard.getNeighborCounts(x, y));
        gameManager.addBoardHighlight(x, y);
        setInspectTile(space.tile);
      } else {
        setInspectTile(null);
      }
    } else {
      const shouldRotatePlacedTile =
        selectedGridCell && x == selectedGridCell.x && y == selectedGridCell.y;

      if (shouldRotatePlacedTile) {
        gameManager.rotateSelectedItem();
      } else {
        if (selectedGridCell) {
          // remove existing highlight before adding new one
          gameManager.removeBoardHighlight(selectedGridCell.x, selectedGridCell.y);
        }

        gameManager.addBoardHighlight(x, y);
        //   this.gameView.showPlayerActions();
      }

      setSelectedHandItem(gameManager.getSelectedItem());
      setShowPlayerActions(true);
    }

    setSelectedGridCell({ x, y });
  };

  const handleConfirmPlaceCell = () => {
    if (selectedGridCell) {
      const selectedHandIndex = gameManager.getSelectedItemIndex(); // Get selected item index from hand
      const success = gameManager.placeTileBlock(
        selectedGridCell.x,
        selectedGridCell.y,
        selectedHandIndex
      );

      resetSelected();

      if (!success) {
        console.error(
          `Failed to place tile block at (${selectedGridCell.x}, ${selectedGridCell.y}). Invalid placement or non-tile item.`
        );
      } else {
        // Advance the players turn after making a placement
        advanceTurn();
      }
    }
  };

  const handleDeclinePlaceCell = () => {
    resetSelected();
  };

  const handlePlayAgainClick = () => {
    gameManager.resetGame();
    gameManager.startGame();
    setGameState(gameManager.state);
  };

  const advanceTurn = () => {
    gameManager.advanceTurn();
    setForceUpdate(prev => prev + 1);

    if (gameManager.state === GameState.Complete || gameManager.state === GameState.GameOver) {
      if ((gameType == 'daily' || gameType == 'mini') && userScoreHistory) {
        const finalScore = gameManager.getCalculatedPlayerScore();
        userScoreHistory.saveGameResult({
          score: finalScore,
          result: gameManager.state,
        });
      }
    }

    setGameState(gameManager.state);
  };

  const childUpdate = () => {
    setSelectedHandItem(gameManager.getSelectedItem());
    setForceUpdate(prev => prev + 1);
  };

  return (
    <div className="game-view">
      {activeTool !== '3d' && (
        <div className="html-game-view-wrapper">
          <div className="html-game-view-inner">
            <div className="info-bar">
              <div className="help">
                <button className="button warn" onClick={handleQuit}>
                  <svg id="icon-arrow_back_ios" viewBox="0 0 24 24">
                    <path d="M11.672 3.891l-8.109 8.109 8.109 8.109-1.781 1.781-9.891-9.891 9.891-9.891z"></path>
                  </svg>
                </button>
                <button className="button" onClick={handleOpenHelp}>
                  <svg id="icon-info" viewBox="0 0 24 24">
                    <path d="M12.984 9v-2.016h-1.969v2.016h1.969zM12.984 17.016v-6h-1.969v6h1.969zM12 2.016q4.125 0 7.055 2.93t2.93 7.055-2.93 7.055-7.055 2.93-7.055-2.93-2.93-7.055 2.93-7.055 7.055-2.93z"></path>
                  </svg>
                </button>
                <button
                  className="button"
                  onClick={handleBoardViewClick}
                  title={BOARD_VIEW_TITLES[boardView]}
                  aria-label={BOARD_VIEW_TITLES[boardView]}
                >
                  {BOARD_VIEW_ICONS[boardView]}
                </button>
              </div>
              <Scoreboard ecology={ecoScore} population={popScore} />
            </div>
            {boardView === 'flat' ? (
              <GameBoardGrid
                gameBoard={gameManager.gameBoard}
                handleCellClick={handleCellClick}
                selectedHandItem={selectedHandItem}
                selectedGridCell={selectedGridCell}
                forceUpdate={forceUpdate}
                animate={true}
              />
            ) : (
              <GameBoard3D
                mode={boardView === '3d' ? 'models' : 'glyphs'}
                gameBoard={gameManager.gameBoard}
                handleCellClick={handleCellClick}
                selectedHandItem={selectedHandItem}
                selectedGridCell={selectedGridCell}
                forceUpdate={forceUpdate}
                onError={() => changeBoardView('flat')}
              />
            )}
            {gameState === GameState.Playing && (
              <PlayerControls
                gameManager={gameManager}
                activeTool={activeTool}
                setActiveTool={handleToolChangeClick}
                inspectTile={inspectTile}
                showPlayerActions={showPlayerActions}
                confirmPlacement={handleConfirmPlaceCell}
                declinePlacement={handleDeclinePlaceCell}
                selectedGridCell={selectedGridCell}
                forceUpdate={forceUpdate}
                gameViewUpdateTrigger={childUpdate}
              />
            )}
            {(gameState === GameState.Complete || gameState === GameState.GameOver) && (
              <EndGameRecap
                gameManager={gameManager}
                gameState={gameState}
                handlePlayAgainClick={handlePlayAgainClick}
                userScoreHistory={userScoreHistory}
                gameType={gameType}
              />
            )}
            <AboutModal isShowing={showHelp} handleClose={handleCloseHelp} />
          </div>
        </div>
      )}
      {activeTool === '3d' && (
        <ThreeDView gameManager={gameManager} setActiveTool={handleToolChangeClick} />
      )}
    </div>
  );
};

export default GameView;
