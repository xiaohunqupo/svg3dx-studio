import * as THREE from "three";
import { setPickData, getPickData } from "svg3dx-viewer";

/** Editor axes for `<g role="locator">` pose sockets. */
export function attachLocatorAxes(host: THREE.Object3D, size = 48): THREE.AxesHelper {
  for (const child of [...host.children]) {
    if (child.userData?.locatorAxes) {
      host.remove(child);
      (child as THREE.AxesHelper).dispose();
    }
  }
  const axes = new THREE.AxesHelper(size);
  axes.name = "locator-axes";
  axes.userData.locatorAxes = true;
  axes.userData.skipFitBounds = true;
  const pick = getPickData(host);
  if (pick) setPickData(axes, { ...pick });
  host.add(axes);
  return axes;
}