// The "Mini games" area under the player (scroll down on the player to reach it) and the two small games that live there:
// Tic Tac Toe and Snake. Piano Tiles is in PianoTiles.js (its level is made from the song that is playing).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TouchableOpacity, PanResponder, StyleSheet, Animated, Easing, useWindowDimensions } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTheme } from './theme';
import { tr } from './i18n';

let AS = null;
try {
  const mod = require('@react-native-async-storage/async-storage');
  AS = mod.default || mod;
} catch (e) {
  AS = null;
}

// ---------------------------------------------------------------------------------------------------------------
// the area itself: three cards, drawn on the player's own background (so it follows the chosen theme)
export function MiniGamesArea({ song, onOpen, minHeight }) {
  const { t } = useTheme();
  const card = t.isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)';
  return (
    <View style={{ minHeight: minHeight || 0, paddingHorizontal: 18, paddingTop: 26, paddingBottom: 40 }}>
      <Text style={{ color: t.text, fontSize: 22, fontWeight: '800' }}>{tr('Mini games')}</Text>
      <Text style={{ color: t.muted, fontSize: 13.5, marginTop: 4, marginBottom: 16 }}>{tr('Play while the music keeps going')}</Text>

      <TouchableOpacity activeOpacity={0.9} onPress={() => onOpen('tiles')} style={{ borderRadius: 22, overflow: 'hidden' }}>
        <LinearGradient colors={['#4FB8FF', '#B479F5', '#FB6CD2']} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={{ padding: 18, minHeight: 150, justifyContent: 'space-between' }}>
          <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
            <View style={{ flexDirection: 'row' }}>
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={{ width: 22, height: 46 + (i % 2) * 18, marginRight: 4, borderRadius: 4, backgroundColor: i === 1 || i === 2 ? '#000' : 'rgba(255,255,255,0.35)' }} />
              ))}
            </View>
            <View style={{ width: 42, height: 42, borderRadius: 21, backgroundColor: 'rgba(255,255,255,0.28)', alignItems: 'center', justifyContent: 'center' }}>
              <Ionicons name="play" size={22} color="#fff" style={{ marginLeft: 3 }} />
            </View>
          </View>
          <View>
            <Text style={{ color: '#fff', fontSize: 20, fontWeight: '900' }}>{tr('Piano Tiles')}</Text>
            <Text numberOfLines={1} style={{ color: 'rgba(255,255,255,0.92)', fontSize: 12.5, fontWeight: '600', marginTop: 3 }}>
              {song && song.title ? song.title + ' · ' : ''}
              {tr('Tiles made from this song’s own beats')}
            </Text>
          </View>
        </LinearGradient>
      </TouchableOpacity>

      <View style={{ flexDirection: 'row', marginTop: 14 }}>
        <TouchableOpacity activeOpacity={0.85} onPress={() => onOpen('tictactoe')} style={{ flex: 1, marginRight: 7, borderRadius: 20, backgroundColor: card, padding: 16, minHeight: 124, justifyContent: 'space-between' }}>
          <Ionicons name="grid" size={30} color="#FF9F0A" />
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '800' }}>{tr('Tic Tac Toe')}</Text>
        </TouchableOpacity>
        <TouchableOpacity activeOpacity={0.85} onPress={() => onOpen('snake')} style={{ flex: 1, marginLeft: 7, borderRadius: 20, backgroundColor: card, padding: 16, minHeight: 124, justifyContent: 'space-between' }}>
          <Ionicons name="infinite" size={32} color="#34C759" />
          <Text style={{ color: t.text, fontSize: 16, fontWeight: '800' }}>{tr('Snake')}</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

// a full-screen frame for the small games: title, back button, the theme's background
function Frame({ title, onClose, children, right }) {
  const { t } = useTheme();
  const insets = useSafeAreaInsets();
  const enter = useRef(new Animated.Value(0)).current;
  const win = useWindowDimensions();
  useEffect(() => {
    Animated.timing(enter, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
  }, [enter]);
  return (
    <Animated.View
      style={[
        StyleSheet.absoluteFill,
        { backgroundColor: t.bg, zIndex: 60, elevation: 60, paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12, transform: [{ translateY: enter.interpolate({ inputRange: [0, 1], outputRange: [win.height, 0] }) }] },
      ]}
    >
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, height: 48 }}>
        <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }} style={{ width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: t.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(0,0,0,0.07)' }}>
          <Ionicons name="chevron-down" size={24} color={t.text} />
        </TouchableOpacity>
        <Text style={{ flex: 1, textAlign: 'center', color: t.text, fontSize: 17, fontWeight: '800' }}>{title}</Text>
        <View style={{ minWidth: 40, alignItems: 'flex-end' }}>{right || null}</View>
      </View>
      <View style={{ flex: 1 }}>{children}</View>
    </Animated.View>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Tic Tac Toe: against the phone (it is good, but it sometimes slips so it can be beaten) or with a friend
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
function winnerOf(b) {
  for (let i = 0; i < LINES.length; i++) {
    const [x, y, z] = LINES[i];
    if (b[x] && b[x] === b[y] && b[x] === b[z]) return { who: b[x], line: LINES[i] };
  }
  return null;
}
function minimax(b, turn, me) {
  const w = winnerOf(b);
  if (w) return w.who === me ? 10 : -10;
  if (b.every((c) => c)) return 0;
  let best = turn === me ? -99 : 99;
  for (let i = 0; i < 9; i++) {
    if (b[i]) continue;
    b[i] = turn;
    const v = minimax(b, turn === 'X' ? 'O' : 'X', me);
    b[i] = null;
    if (turn === me) best = Math.max(best, v);
    else best = Math.min(best, v);
  }
  return best;
}
function cpuMove(b) {
  const free = [];
  for (let i = 0; i < 9; i++) if (!b[i]) free.push(i);
  if (Math.random() < 0.18) return free[Math.floor(Math.random() * free.length)]; // a slip
  let best = -99;
  let pick = free[0];
  const tie = [];
  free.forEach((i) => {
    b[i] = 'O';
    const v = minimax(b, 'X', 'O');
    b[i] = null;
    if (v > best) {
      best = v;
      tie.length = 0;
    }
    if (v === best) tie.push(i);
  });
  pick = tie[Math.floor(Math.random() * tie.length)];
  return pick;
}

export function TicTacToe({ onClose }) {
  const { t } = useTheme();
  const win = useWindowDimensions();
  const [board, setBoard] = useState(Array(9).fill(null));
  const [turn, setTurn] = useState('X');
  const [vsCpu, setVsCpu] = useState(true);
  const [score, setScore] = useState({ X: 0, O: 0, D: 0 });
  const [starter, setStarter] = useState('X');
  const res = winnerOf(board);
  const full = board.every((c) => c);
  const over = !!res || full;
  const size = Math.min(win.width - 48, 360);

  const finishCheck = (b) => {
    const w = winnerOf(b);
    if (w) setScore((s) => ({ ...s, [w.who]: s[w.who] + 1 }));
    else if (b.every((c) => c)) setScore((s) => ({ ...s, D: s.D + 1 }));
  };
  const play = (i) => {
    if (board[i] || over) return;
    if (vsCpu && turn !== 'X') return;
    const b = board.slice();
    b[i] = turn;
    setBoard(b);
    finishCheck(b);
    setTurn(turn === 'X' ? 'O' : 'X');
  };
  // the phone answers
  useEffect(() => {
    if (!vsCpu || turn !== 'O' || over) return undefined;
    const id = setTimeout(() => {
      const b = board.slice();
      const m = cpuMove(b);
      b[m] = 'O';
      setBoard(b);
      finishCheck(b);
      setTurn('X');
    }, 480);
    return () => clearTimeout(id);
  }, [turn, vsCpu, over]);
  const again = () => {
    const next = starter === 'X' ? 'O' : 'X';
    setStarter(next);
    setBoard(Array(9).fill(null));
    setTurn(next);
  };
  const reset = (cpu) => {
    setVsCpu(cpu);
    setScore({ X: 0, O: 0, D: 0 });
    setStarter('X');
    setBoard(Array(9).fill(null));
    setTurn('X');
  };
  const cell = size / 3;
  const status = res
    ? vsCpu
      ? res.who === 'X'
        ? tr('You win!')
        : tr('Computer wins')
      : (res.who === 'X' ? 'X ' : 'O ') + tr('wins')
    : full
    ? tr('Draw')
    : vsCpu
    ? turn === 'X'
      ? tr('Your turn')
      : tr('Computer is thinking…')
    : turn + ' · ' + tr('Your turn');

  return (
    <Frame title={tr('Tic Tac Toe')} onClose={onClose}>
      <View style={{ alignItems: 'center', paddingTop: 10 }}>
        <View style={{ flexDirection: 'row', backgroundColor: t.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)', borderRadius: 18, padding: 3 }}>
          {[
            [true, tr('Computer')],
            [false, tr('2 players')],
          ].map((x) => (
            <TouchableOpacity key={String(x[0])} onPress={() => reset(x[0])} style={{ paddingHorizontal: 16, height: 32, borderRadius: 15, justifyContent: 'center', backgroundColor: vsCpu === x[0] ? t.accent : 'transparent' }}>
              <Text style={{ color: vsCpu === x[0] ? t.onAccent : t.text, fontWeight: '700', fontSize: 13 }}>{x[1]}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={{ flexDirection: 'row', marginTop: 18 }}>
          {[
            ['X', vsCpu ? tr('You') : 'X', score.X],
            ['D', tr('Draw'), score.D],
            ['O', vsCpu ? tr('Computer') : 'O', score.O],
          ].map((x) => (
            <View key={x[0]} style={{ alignItems: 'center', marginHorizontal: 18 }}>
              <Text style={{ color: t.text, fontSize: 26, fontWeight: '900' }}>{x[2]}</Text>
              <Text style={{ color: t.muted, fontSize: 12, fontWeight: '700' }}>{x[1]}</Text>
            </View>
          ))}
        </View>
        <Text style={{ color: t.text, fontSize: 18, fontWeight: '800', marginTop: 18, marginBottom: 16, height: 24 }}>{status}</Text>
        <View style={{ width: size, height: size }}>
          {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => {
            const r = Math.floor(i / 3);
            const c = i % 3;
            const hot = res && res.line.indexOf(i) >= 0;
            return (
              <TouchableOpacity
                key={i}
                activeOpacity={0.7}
                onPress={() => play(i)}
                style={{
                  position: 'absolute',
                  left: c * cell,
                  top: r * cell,
                  width: cell,
                  height: cell,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRightWidth: c < 2 ? 3 : 0,
                  borderBottomWidth: r < 2 ? 3 : 0,
                  borderColor: t.track,
                  backgroundColor: hot ? 'rgba(52,199,89,0.22)' : 'transparent',
                }}
              >
                {board[i] === 'X' ? <Ionicons name="close" size={cell * 0.62} color="#FF6B6B" /> : null}
                {board[i] === 'O' ? <Ionicons name="ellipse-outline" size={cell * 0.5} color="#4FB8FF" /> : null}
              </TouchableOpacity>
            );
          })}
        </View>
        {over ? (
          <TouchableOpacity onPress={again} activeOpacity={0.85} style={{ marginTop: 26, paddingHorizontal: 30, height: 46, borderRadius: 23, backgroundColor: t.accent, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: t.onAccent, fontWeight: '800', fontSize: 15 }}>{tr('New game')}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </Frame>
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Snake: swipe to turn. Eat the food, do not hit the wall or yourself.
const COLS = 16;
const SNAKE_BEST = 'mm_snake_best_v1';
export function Snake({ onClose }) {
  const { t } = useTheme();
  const win = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const cell = Math.floor((win.width - 24) / COLS);
  const rows = Math.max(10, Math.min(24, Math.floor((win.height - insets.top - insets.bottom - 200) / cell)));
  const bw = cell * COLS;
  const bh = cell * rows;

  const [snake, setSnake] = useState(() => [
    { x: 5, y: Math.floor(rows / 2) },
    { x: 4, y: Math.floor(rows / 2) },
    { x: 3, y: Math.floor(rows / 2) },
  ]);
  const [food, setFood] = useState({ x: 11, y: Math.floor(rows / 2) });
  const [state, setState] = useState('ready'); // ready | play | over
  const [score, setScore] = useState(0);
  const [best, setBest] = useState(0);
  const dir = useRef({ x: 1, y: 0 });
  const nextDir = useRef({ x: 1, y: 0 });
  const snakeRef = useRef(snake);
  const foodRef = useRef(food);
  const scoreRef = useRef(0);
  const stateRef = useRef('ready');
  stateRef.current = state;

  useEffect(() => {
    let alive = true;
    if (AS) AS.getItem(SNAKE_BEST).then((v) => alive && v && setBest(parseInt(v, 10) || 0)).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const placeFood = (sn) => {
    for (let k = 0; k < 200; k++) {
      const f = { x: Math.floor(Math.random() * COLS), y: Math.floor(Math.random() * rows) };
      if (!sn.some((p) => p.x === f.x && p.y === f.y)) return f;
    }
    return { x: 0, y: 0 };
  };
  const start = () => {
    const mid = Math.floor(rows / 2);
    const sn = [
      { x: 5, y: mid },
      { x: 4, y: mid },
      { x: 3, y: mid },
    ];
    dir.current = { x: 1, y: 0 };
    nextDir.current = { x: 1, y: 0 };
    snakeRef.current = sn;
    scoreRef.current = 0;
    const f = placeFood(sn);
    foodRef.current = f;
    setSnake(sn);
    setFood(f);
    setScore(0);
    setState('play');
  };
  const turn = (dx, dy) => {
    const d = dir.current;
    if (dx === -d.x && dy === -d.y) return; // no turning back on yourself
    nextDir.current = { x: dx, y: dy };
  };

  // the game steps (a little faster with every food)
  useEffect(() => {
    if (state !== 'play') return undefined;
    const ms = Math.max(65, 150 - scoreRef.current * 3);
    const id = setInterval(() => {
      dir.current = nextDir.current;
      const sn = snakeRef.current;
      const head = { x: sn[0].x + dir.current.x, y: sn[0].y + dir.current.y };
      const eat = head.x === foodRef.current.x && head.y === foodRef.current.y;
      const body = eat ? sn : sn.slice(0, -1);
      if (head.x < 0 || head.y < 0 || head.x >= COLS || head.y >= rows || body.some((p) => p.x === head.x && p.y === head.y)) {
        setState('over');
        const sc = scoreRef.current;
        setBest((b) => {
          if (sc > b) {
            if (AS) AS.setItem(SNAKE_BEST, String(sc)).catch(() => {});
            return sc;
          }
          return b;
        });
        return;
      }
      const ns = [head].concat(sn);
      if (!eat) ns.pop();
      snakeRef.current = ns;
      setSnake(ns);
      if (eat) {
        scoreRef.current += 1;
        setScore(scoreRef.current);
        const f = placeFood(ns);
        foodRef.current = f;
        setFood(f);
      }
    }, ms);
    return () => clearInterval(id);
  }, [state, score]);

  // swipes: each time the finger has moved far enough in one direction the snake turns
  const anchor = useRef({ x: 0, y: 0 });
  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => {
        anchor.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
        if (stateRef.current !== 'play') {
          // a tap starts the game
        }
      },
      onPanResponderMove: (e) => {
        if (stateRef.current !== 'play') return;
        const dx = e.nativeEvent.pageX - anchor.current.x;
        const dy = e.nativeEvent.pageY - anchor.current.y;
        if (Math.abs(dx) < 14 && Math.abs(dy) < 14) return;
        if (Math.abs(dx) > Math.abs(dy)) turn(dx > 0 ? 1 : -1, 0);
        else turn(0, dy > 0 ? 1 : -1);
        anchor.current = { x: e.nativeEvent.pageX, y: e.nativeEvent.pageY };
      },
      onPanResponderRelease: () => {
        if (stateRef.current !== 'play') startRef.current();
      },
    })
  ).current;
  const startRef = useRef(start);
  startRef.current = start;

  const dark = t.isDark;
  return (
    <Frame title={tr('Snake')} onClose={onClose}>
      <View style={{ alignItems: 'center', paddingTop: 8 }}>
        <View style={{ flexDirection: 'row', marginBottom: 12 }}>
          <View style={{ alignItems: 'center', marginHorizontal: 22 }}>
            <Text style={{ color: t.text, fontSize: 26, fontWeight: '900' }}>{score}</Text>
            <Text style={{ color: t.muted, fontSize: 12, fontWeight: '700' }}>{tr('Score')}</Text>
          </View>
          <View style={{ alignItems: 'center', marginHorizontal: 22 }}>
            <Text style={{ color: t.text, fontSize: 26, fontWeight: '900' }}>{best}</Text>
            <Text style={{ color: t.muted, fontSize: 12, fontWeight: '700' }}>{tr('Best')}</Text>
          </View>
        </View>
        <View {...pan.panHandlers} style={{ width: bw, height: bh, borderRadius: 12, overflow: 'hidden', backgroundColor: dark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.05)', borderWidth: 2, borderColor: t.track }}>
          <View pointerEvents="none" style={{ position: 'absolute', left: food.x * cell + 2, top: food.y * cell + 2, width: cell - 4, height: cell - 4, borderRadius: (cell - 4) / 2, backgroundColor: '#FF453A' }} />
          {snake.map((p, i) => (
            <View
              key={i}
              pointerEvents="none"
              style={{ position: 'absolute', left: p.x * cell + 1, top: p.y * cell + 1, width: cell - 2, height: cell - 2, borderRadius: i === 0 ? cell * 0.35 : cell * 0.22, backgroundColor: i === 0 ? '#30D158' : '#34C759', opacity: i === 0 ? 1 : 0.92 - Math.min(0.4, i * 0.012) }}
            />
          ))}
          {state !== 'play' ? (
            <View pointerEvents="none" style={{ ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', backgroundColor: dark ? 'rgba(0,0,0,0.5)' : 'rgba(255,255,255,0.65)' }}>
              <Text style={{ color: t.text, fontSize: 20, fontWeight: '900' }}>{state === 'over' ? tr('Game over') : tr('Swipe to turn')}</Text>
              <Text style={{ color: t.muted, fontSize: 13, marginTop: 6 }}>{state === 'over' ? tr('Tap to play again') : tr('Tap to start')}</Text>
            </View>
          ) : null}
        </View>
      </View>
    </Frame>
  );
}
