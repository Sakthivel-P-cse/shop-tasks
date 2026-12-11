import { Ionicons } from "@expo/vector-icons";
import { statusLabels, summarizeDay, type PublicRun, type RunStatus } from "@shop/shared";
import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Pressable, StyleSheet, Text, TextInput, View, type TextInputProps } from "react-native";

/** Open water: frosted glass over an ocean. Matches web/src/app/globals.css. */
export const colors = {
  board: "#06294a",
  boardSoft: "#1b4f7a",
  marigold: "#ffc42e",
  action: "#0369a1",
  ink: "#062033",
  muted: "#31536b",
  ground: "#dff3fd",
  line: "#bfdcec",
  white: "#ffffff",
  mint: "#d1fae5",
  danger: "#b91c1c",
  glass: "rgba(255,255,255,0.58)",
  glassEdge: "rgba(255,255,255,0.9)",
  glassBoard: "rgba(6,41,74,0.93)",
} as const;

/** Colour behind the glass: without it translucent cards look like plain white. */
export const wash =
  "radial-gradient(circle at 0% 10%, rgba(56,189,248,0.6) 0%, transparent 55%), " +
  "radial-gradient(circle at 100% 0%, rgba(34,211,238,0.55) 0%, transparent 50%), " +
  "radial-gradient(circle at 100% 85%, rgba(14,165,233,0.5) 0%, transparent 55%), " +
  "radial-gradient(circle at 0% 100%, rgba(125,211,252,0.6) 0%, transparent 50%)";

export const fonts = {
  regular: "AnekLatin_400Regular",
  medium: "AnekLatin_600SemiBold",
  bold: "AnekLatin_800ExtraBold",
} as const;

export const gem = "linear-gradient(135deg, #22d3ee 0%, #1d4ed8 100%)";
const button = "linear-gradient(135deg, #0284c7 0%, #1d4ed8 100%)";

/** A value that runs 0 to 1, once or forever. It stays still for people who turn motion off. */
function useMotion(duration: number, { loop = false, delay = 0 } = {}) {
  const [value] = useState(() => new Animated.Value(0));
  useEffect(() => {
    let animation: Animated.CompositeAnimation | undefined;
    let gone = false;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => {
      if (gone) return;
      if (reduced) return value.setValue(loop ? 0 : 1);
      const timing = Animated.timing(value, {
        toValue: 1,
        duration,
        delay,
        easing: loop ? Easing.linear : Easing.out(Easing.exp),
        useNativeDriver: true,
      });
      animation = loop ? Animated.loop(timing) : timing;
      animation.start();
    });
    return () => {
      gone = true;
      animation?.stop();
    };
  }, [value, duration, loop, delay]);
  return value;
}

/** Water filling a panel: a very round square turning below the edge reads as a rolling wave. */
function Water({ level }: { level: number }) {
  const slow = useMotion(11000, { loop: true });
  const fast = useMotion(7000, { loop: true });
  const rise = useMotion(1600);
  const height = 24 + level * 90;
  return (
    <Animated.View
      pointerEvents="none"
      style={[StyleSheet.absoluteFill, { transform: [{ translateY: rise.interpolate({ inputRange: [0, 1], outputRange: [height, 0] }) }] }]}
    >
      {[
        { turn: fast, color: "rgba(56,189,248,0.38)", lift: 0 },
        { turn: slow, color: "rgba(34,211,238,0.24)", lift: 9 },
      ].map(({ turn, color, lift }) => (
        <Animated.View
          key={color}
          style={[
            styles.wave,
            {
              bottom: height + lift - 620,
              backgroundColor: color,
              transform: [{ rotate: turn.interpolate({ inputRange: [0, 1], outputRange: ["0deg", "360deg"] }) }],
            },
          ]}
        />
      ))}
    </Animated.View>
  );
}

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function Field({ label, style, ...props }: TextInputProps & { label: string }) {
  return (
    <View style={styles.field}>
      <Text style={styles.label}>{label}</Text>
      <TextInput accessibilityLabel={label} style={[styles.input, style]} autoCapitalize="none" placeholderTextColor={colors.muted} {...props} />
    </View>
  );
}

export function Button({
  title,
  onPress,
  disabled,
  variant = "primary",
  icon,
}: {
  title: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: "primary" | "secondary" | "quiet";
  icon?: IconName;
}) {
  const color = variant === "primary" ? colors.white : colors.action;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [styles.button, styles[variant], pressed && styles.pressed, disabled && styles.disabled]}
    >
      {icon ? <Ionicons name={icon} size={20} color={color} /> : null}
      <Text style={[styles.buttonText, { color }]}>{title}</Text>
    </Pressable>
  );
}

export function ErrorText({ message }: { message: string }) {
  return message ? (
    <Text accessibilityRole="alert" style={styles.error}>
      {message}
    </Text>
  ) : null;
}

/** Colour is never the only cue: every status also has its own icon and word. */
const looks: Record<RunStatus, { icon: IconName; bg: string; fg: string; plate: string; plateText: string; stop: string }> = {
  PENDING: { icon: "ellipse-outline", bg: "#fef3c7", fg: "#78350f", plate: colors.marigold, plateText: colors.ink, stop: colors.marigold },
  IN_PROGRESS: { icon: "time", bg: "#dbeafe", fg: "#1e3a8a", plate: "#1d4ed8", plateText: colors.white, stop: "#60a5fa" },
  SUBMITTED: { icon: "eye", bg: "#ede9fe", fg: "#4c1d95", plate: "#6d28d9", plateText: colors.white, stop: "#a78bfa" },
  APPROVED: { icon: "checkmark-circle", bg: colors.mint, fg: "#064e3b", plate: "#047857", plateText: colors.white, stop: "#34d399" },
  OVERDUE: { icon: "alert-circle", bg: "#fee2e2", fg: "#7f1d1d", plate: colors.danger, plateText: colors.white, stop: "#f87171" },
  FAILED: { icon: "close-circle", bg: "#fee2e2", fg: "#7f1d1d", plate: "#fee2e2", plateText: "#7f1d1d", stop: "#fca5a5" },
  EXCUSED: { icon: "remove-circle", bg: "#e7e5e4", fg: "#44403c", plate: "#e7e5e4", plateText: "#44403c", stop: "#a8a29e" },
};

export function StatusBadge({ status, label }: { status: RunStatus; label?: string }) {
  const look = looks[status];
  return (
    <View style={[styles.badge, { backgroundColor: look.bg }]}>
      <Ionicons name={look.icon} size={14} color={look.fg} />
      <Text style={[styles.badgeText, { color: look.fg }]}>{label ?? statusLabels[status]}</Text>
    </View>
  );
}

const clock = new Intl.DateTimeFormat("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/** The due time, set like a route number on a bus board. */
export function TimePlate({ run }: { run: PublicRun }) {
  const look = looks[run.status];
  const [time, meridiem] = clock.format(new Date(run.dueAt)).split(/\s/);
  return (
    <View style={[styles.plate, { backgroundColor: look.plate }]}>
      <Text style={[styles.plateTime, { color: look.plateText }]}>{time}</Text>
      <Text style={[styles.plateMeridiem, { color: look.plateText }]}>{meridiem?.toUpperCase()}</Text>
    </View>
  );
}

/** One task in a list: time plate, title, who or where, status. */
export function TaskCard({
  run,
  detail,
  statusLabel,
  onPress,
  children,
  index = 0,
}: {
  run: PublicRun;
  detail: string;
  statusLabel?: string;
  onPress?: () => void;
  children?: React.ReactNode;
  index?: number;
}) {
  const shown = useMotion(600, { delay: Math.min(index, 6) * 70 });
  return (
    <Animated.View
      style={[styles.card, { opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [22, 0] }) }] }]}
    >
      <Pressable
        accessibilityRole={onPress ? "button" : undefined}
        onPress={onPress}
        disabled={!onPress}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <TimePlate run={run} />
        <View style={styles.grow}>
          <Text style={styles.cardTitle}>{run.task.title}</Text>
          <Text style={styles.muted}>{detail}</Text>
          <StatusBadge status={run.status} label={statusLabel} />
        </View>
        {onPress ? <Ionicons name="chevron-forward" size={22} color={colors.muted} /> : null}
      </Pressable>
      {children}
    </Animated.View>
  );
}

/** The whole day at a glance: how much is done, then one stop per task in due order. */
export function DayBoard({ runs, title }: { runs: PublicRun[]; title: string }) {
  const day = summarizeDay(runs);
  return (
    <View style={styles.board}>
      <Water level={day.total ? day.done / day.total : 0} />
      <Text style={styles.boardText}>{title}</Text>
      <View style={styles.boardRow}>
        <Text style={styles.boardCount}>
          {day.done}/{day.total}
        </Text>
        <Text style={styles.boardText}>done</Text>
        <View style={styles.grow} />
        {day.late > 0 && <StatusBadge status="OVERDUE" label={`${day.late} late`} />}
      </View>
      <View
        accessible
        accessibilityLabel={`${day.done} done, ${day.late} late, ${day.review} to review, ${day.open} still to do`}
        style={styles.route}
      >
        {day.stops.slice(0, 16).map((run) => (
          <View key={run.id} style={styles.stopSlot}>
            <View style={styles.routeLine} />
            <View style={[styles.stop, { backgroundColor: looks[run.status].stop }]} />
          </View>
        ))}
      </View>
    </View>
  );
}

/** A large tappable square on the home screen. */
export function Tile({ title, icon, onPress }: { title: string; icon: IconName; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" onPress={onPress} style={({ pressed }) => [styles.tile, pressed && styles.pressed]}>
      <View style={styles.tileIcon}>
        <Ionicons name={icon} size={26} color={colors.white} />
      </View>
      <Text style={styles.tileText}>{title}</Text>
    </Pressable>
  );
}

export const messageOf = (e: unknown): string => (e instanceof Error ? e.message : "Something went wrong");

const type = (family: keyof typeof fonts, size: number, color: string = colors.ink) =>
  ({ fontFamily: fonts[family], fontSize: size, color }) as const;

export const styles = StyleSheet.create({
  screen: { padding: 16, paddingBottom: 40, gap: 14 },
  title: { ...type("bold", 24), marginTop: 6 },
  text: { ...type("regular", 17), lineHeight: 24 },
  muted: type("regular", 15, colors.muted),
  field: { gap: 6 },
  label: type("medium", 15),
  input: { ...type("regular", 17), borderWidth: 1.5, borderColor: colors.glassEdge, borderRadius: 12, minHeight: 52, padding: 12, backgroundColor: "rgba(255,255,255,0.75)" },
  button: { flexDirection: "row", gap: 8, minHeight: 52, borderRadius: 14, paddingHorizontal: 16, paddingVertical: 12, alignItems: "center", justifyContent: "center", borderWidth: 1.5 },
  primary: { backgroundColor: colors.action, backgroundImage: button, borderColor: "rgba(255,255,255,0.45)" },
  secondary: { backgroundColor: colors.glass, borderColor: colors.glassEdge },
  quiet: { backgroundColor: "transparent", borderColor: "transparent" },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.85 },
  disabled: { opacity: 0.45 },
  buttonText: { fontFamily: fonts.medium, fontSize: 17, textAlign: "center", flexShrink: 1 },
  error: { ...type("medium", 15, "#991b1b"), backgroundColor: "#fef2f2", borderWidth: 1, borderColor: "#fecaca", padding: 12, borderRadius: 12 },
  card: { backgroundColor: colors.glass, borderRadius: 18, borderWidth: 1.5, borderColor: colors.glassEdge, padding: 14, gap: 12 },
  cardTitle: type("bold", 18),
  row: { flexDirection: "row", alignItems: "center", gap: 14 },
  grow: { flex: 1, gap: 4 },
  badge: { flexDirection: "row", alignSelf: "flex-start", alignItems: "center", gap: 5, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontFamily: fonts.medium, fontSize: 13 },
  plate: { width: 68, minHeight: 60, borderRadius: 12, alignItems: "center", justifyContent: "center", alignSelf: "flex-start" },
  plateTime: { fontFamily: fonts.bold, fontSize: 20, fontVariant: ["tabular-nums"] },
  plateMeridiem: { fontFamily: fonts.medium, fontSize: 11 },
  board: { backgroundColor: colors.glassBoard, borderWidth: 1, borderColor: "rgba(255,255,255,0.25)", borderRadius: 28, padding: 20, gap: 8, overflow: "hidden" },
  boardRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
  boardText: type("medium", 16, "#e0f2fe"),
  boardCount: { ...type("bold", 52, colors.white), lineHeight: 56 },
  wave: { position: "absolute", left: "50%", marginLeft: -310, width: 620, height: 620, borderRadius: 265 },
  route: { flexDirection: "row", marginTop: 6 },
  stopSlot: { flex: 1, height: 20, alignItems: "center", justifyContent: "center" },
  routeLine: { position: "absolute", left: 0, right: 0, height: 4, backgroundColor: "rgba(255,255,255,0.25)" },
  stop: { width: 14, height: 14, borderRadius: 7 },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  tile: { flexBasis: "30%", flexGrow: 1, maxWidth: "31.5%", minHeight: 104, backgroundColor: colors.glass, borderRadius: 18, borderWidth: 1.5, borderColor: colors.glassEdge, alignItems: "center", justifyContent: "center", gap: 8, padding: 8 },
  tileIcon: { width: 48, height: 48, borderRadius: 18, backgroundColor: colors.action, backgroundImage: gem, alignItems: "center", justifyContent: "center" },
  tileText: { ...type("medium", 14), textAlign: "center" },
});
