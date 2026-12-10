export const navigation = {
  cruiseDistancesPerSecond: 2.2,
  minimumCruise: 10,
  maximumCruise: 360,
  boost: 3,
  precision: 0.2,
  accelerationSeconds: 0.105,
  brakingSeconds: 0.045,
  restSpeed: 0.005,
  orbitRadiansPerSecond: 1.45,
  pinchGain: 0.023,
  maxPinchExponent: 0.48,
  swipeGain: 0.006,
  wheelGestureGapMs: 150,
  fineWheelPixels: 40,
  smoothSeconds: 0.12,
  dragSmoothSeconds: 0.065,
}

type Triple = [number, number, number]

// Use heading alone so movement across the grid stays level even overhead.
export function flightDirection(heading: number, forward: number, right: number, lift: number): Triple {
  const sin = Math.sin(heading)
  const cos = Math.cos(heading)
  const x = right * cos - forward * sin
  const z = -right * sin - forward * cos
  const y = lift
  const length = Math.hypot(x, y, z)
  return length > 1e-8 ? [x / length, y / length, z / length] : [0, 0, 0]
}

// Exact integral of dv/dt = (goal - v) / tau over an interval of constant input.
export function integrateVelocity(speed: number, goal: number, seconds: number, tau: number) {
  const response = -Math.expm1(-seconds / tau)
  return {
    speed: speed + (goal - speed) * response,
    distance: goal * seconds + (speed - goal) * tau * response,
  }
}
