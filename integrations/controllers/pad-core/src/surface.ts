/** パッドを光らせ、押されたことを受け取る先。コントローラーごとに実装する */
export interface Surface {
  /** パッドが押されるたびに、0から始まる番号で呼ぶ */
  onPress(handler: (pad: number) => void): void;
  /** パッドごとの、光らせるかどうか。変わっていなくても何度も呼ばれる */
  show(lit: boolean[]): void;
  /** すべて消して終わる */
  close(): void;
}
