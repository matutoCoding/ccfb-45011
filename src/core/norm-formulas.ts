/**
 * 视距规范解析公式 —— 用于与三维引擎结果做精度对标
 * 参考《公路路线设计规范》JTG D20-2017 第 7.9 节及路线设计手册通式。
 */

/**
 * 圆曲线段横净距法求保证视距(简化经典公式, 适用于 S < 曲线长):
 *   m = R · (1 - cos(S / 2R))
 * 反解: S = 2R · arccos(1 - m/R)
 * @param R 圆曲线半径(m)
 * @param m 视点轨迹线至遮挡物的横向净距(m)
 * @returns 该净距下可保证的视线弦长(m)
 */
export function circularSightDistance(R: number, m: number): number {
  if (m <= 0) return 0;
  const ratio = 1 - m / R;
  if (ratio <= -1) return 0;
  return 2 * R * Math.acos(Math.min(1, ratio));
}

/**
 * 横净距正算: 给定视距 S 求所需横向净距 m
 */
export function requiredClearance(R: number, S: number): number {
  return R * (1 - Math.cos(S / (2 * R)));
}

/**
 * 凸形竖曲线停车视距验算(规范公式):
 * 视线高 h1=1.2m, 物高 h2=0.1m。
 * 当 S <= L(竖曲线长):  L = S²·ω / [2·(√h1+√h2)²]
 * 反解给定 L、ω 时的可用视距:
 *   S = sqrt( 2·L·(√h1+√h2)² / ω )
 * @param L 竖曲线长度(m)
 * @param omega 坡度代数差绝对值
 * @param h1 视点高(m)
 * @param h2 物高(m)
 */
export function crestSightDistance(
  L: number,
  omega: number,
  h1 = 1.2,
  h2 = 0.1,
): number {
  if (omega <= 0) return Infinity;
  const k = 2 * Math.pow(Math.sqrt(h1) + Math.sqrt(h2), 2);
  const S = Math.sqrt((k * L) / omega);
  return S <= L ? S : Infinity; // 本式适用条件 S<=L, 否则视线不受竖曲线控制
}

/**
 * 夜间车灯视距(凹形竖曲线/直线通用简化):
 * 前照灯高 h、光束向下扩散角 β(弧度), 灯光照射距离 S = h / tan(β) 受限时的视距。
 * 凹形竖曲线上更精确的规范式:
 *   S = sqrt( 2·(h + S·tanβ) / ω ) 的迭代解, 这里直接给闭式迭代。
 */
export function headlightSightDistance(
  omega: number,
  h = 0.8,
  betaDeg = 1.5,
  maxIter = 20,
): number {
  const beta = (betaDeg * Math.PI) / 180;
  if (omega <= 1e-9) return h / Math.tan(beta);
  // 解 ω·S²/2 - 2tanβ·S - 2h = 0
  const a = omega / 2;
  const b = -2 * Math.tan(beta);
  const c = -2 * h;
  const disc = b * b - 4 * a * c;
  const S = (-b + Math.sqrt(disc)) / (2 * a);
  void maxIter;
  return S;
}

/**
 * 停车视距组成(规范模型, 用于复核规范表):
 * S = v·t/3.6 + v²/(254·(φ+i))  (v: km/h, t 反应时间 2.5s, φ 路面摩阻系数, i 纵坡)
 */
export function stoppingSightDistanceModel(
  speedKmh: number,
  phi = 0.35,
  grade = 0,
  reactionTime = 2.5,
): number {
  const reaction = (speedKmh * reactionTime) / 3.6;
  const braking = (speedKmh * speedKmh) / (254 * (phi + grade));
  return reaction + braking;
}
