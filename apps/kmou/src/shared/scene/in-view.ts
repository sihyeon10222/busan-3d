import { Frustum, Matrix4, Sphere, type PerspectiveCamera } from 'three/webgpu'

/** 카메라의 화면 안에 드는지 묻는 것. 프레임마다 aim을 한 번 부르고 여러 번 묻는다 */
export class InView {
  private frustum = new Frustum()
  private matrix = new Matrix4()
  private ball = new Sphere()

  aim(camera: PerspectiveCamera) {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse)
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem, camera.reversedDepth)
  }

  has(x: number, y: number, z: number, r: number) {
    this.ball.center.set(x, y, z)
    this.ball.radius = r
    return this.frustum.intersectsSphere(this.ball)
  }
}
