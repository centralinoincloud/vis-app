const VERTEX_SHADER = `
  attribute vec2 a_position;
  attribute vec2 a_texCoord;
  varying vec2 v_texCoord;
  void main() {
    gl_Position = vec4(a_position, 0.0, 1.0);
    v_texCoord = a_texCoord;
  }
`;

const FRAGMENT_SHADER = `
  precision mediump float;
  varying vec2 v_texCoord;
  uniform sampler2D y_texture;
  uniform sampler2D u_texture;
  uniform sampler2D v_texture;

  void main() {
    float y = texture2D(y_texture, v_texCoord).r;
    float u = texture2D(u_texture, v_texCoord).r - 0.5;
    float v = texture2D(v_texture, v_texCoord).r - 0.5;

    float r = y + 1.402 * v;
    float g = y - 0.344 * u - 0.714 * v;
    float b = y + 1.772 * u;

    gl_FragColor = vec4(r, g, b, 1.0);
  }
`;

export class YuvRenderer {

  private readonly gl: WebGLRenderingContext;

  private readonly program: WebGLProgram;

  private readonly yTexture: WebGLTexture;

  private readonly uTexture: WebGLTexture;

  private readonly vTexture: WebGLTexture;

  constructor(private canvas: HTMLCanvasElement) {

    const gl = canvas.getContext('webgl', { antialias: false, alpha: false });

    if (!gl)
      throw new Error('WebGL not supported');

    this.gl = gl;

    this.program = this.createProgram();

    this.yTexture = this.createTexture(0);

    this.uTexture = this.createTexture(1);

    this.vTexture = this.createTexture(2);

    this.setupGeometry();
  }

  private createShader(type: number, source: string): WebGLShader {

    const gl = this.gl;

    const shader = gl.createShader(type)!;

    gl.shaderSource(shader, source);

    gl.compileShader(shader);

    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {

      const error = gl.getShaderInfoLog(shader);

      gl.deleteShader(shader);

      throw new Error(`Shader compile error: ${error}`);
    }

    return shader;
  }

  private createProgram(): WebGLProgram {

    const gl = this.gl;

    const vertexShader = this.createShader(gl.VERTEX_SHADER, VERTEX_SHADER);

    const fragmentShader = this.createShader(gl.FRAGMENT_SHADER, FRAGMENT_SHADER);

    const program = gl.createProgram()!;

    gl.attachShader(program, vertexShader);

    gl.attachShader(program, fragmentShader);

    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {

      const error = gl.getProgramInfoLog(program);

      throw new Error(`Program link error: ${error}`);
    }

    gl.useProgram(program);

    gl.uniform1i(gl.getUniformLocation(program, 'y_texture'), 0);

    gl.uniform1i(gl.getUniformLocation(program, 'u_texture'), 1);

    gl.uniform1i(gl.getUniformLocation(program, 'v_texture'), 2);

    return program;
  }

  private createTexture(unit: number): WebGLTexture {

    const gl = this.gl;

    const texture = gl.createTexture()!;

    gl.activeTexture(gl.TEXTURE0 + unit);

    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);

    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    return texture;
  }

  private setupGeometry() {

    const gl = this.gl;

    const positionBuffer = gl.createBuffer();

    gl.bindBuffer(gl.ARRAY_BUFFER, positionBuffer);

    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      -1, -1,  1, -1,  -1, 1,
      -1,  1,  1, -1,   1, 1,
    ]), gl.STATIC_DRAW);

    const positionLocation = gl.getAttribLocation(this.program, 'a_position');

    gl.enableVertexAttribArray(positionLocation);

    gl.vertexAttribPointer(positionLocation, 2, gl.FLOAT, false, 0, 0);

    const texCoordBuffer = gl.createBuffer();

    gl.bindBuffer(gl.ARRAY_BUFFER, texCoordBuffer);

    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([
      0, 1,  1, 1,  0, 0,
      0, 0,  1, 1,  1, 0,
    ]), gl.STATIC_DRAW);

    const texCoordLocation = gl.getAttribLocation(this.program, 'a_texCoord');

    gl.enableVertexAttribArray(texCoordLocation);

    gl.vertexAttribPointer(texCoordLocation, 2, gl.FLOAT, false, 0, 0);
  }

  isContextLost(): boolean {
    return this.gl.isContextLost();
  }

  getCanvas(): HTMLCanvasElement {
    return this.canvas;
  }

  render(data: number[], width: number, height: number) {

    if (this.gl.isContextLost()) {
      return;
    }

    const gl = this.gl;

    const displayWidth = this.canvas.clientWidth;

    const displayHeight = this.canvas.clientHeight;

    if (this.canvas.width !== displayWidth || this.canvas.height !== displayHeight) {
      this.canvas.width = displayWidth;
      this.canvas.height = displayHeight;
    }

    const frameAspect = width / height;

    const canvasAspect = displayWidth / displayHeight;

    let viewportX = 0;

    let viewportY = 0;

    let viewportWidth = displayWidth;

    let viewportHeight = displayHeight;

    if (frameAspect > canvasAspect) {
      viewportHeight = displayWidth / frameAspect;
      viewportY = (displayHeight - viewportHeight) / 2;
    } else {
      viewportWidth = displayHeight * frameAspect;
      viewportX = (displayWidth - viewportWidth) / 2;
    }

    gl.viewport(0, 0, displayWidth, displayHeight);

    gl.clearColor(0, 0, 0, 1);

    gl.clear(gl.COLOR_BUFFER_BIT);

    gl.viewport(viewportX, viewportY, viewportWidth, viewportHeight);

    const frameSize = width * height;

    const chromaWidth = width >> 1;

    const chromaHeight = height >> 1;

    const chromaSize = chromaWidth * chromaHeight;

    const yData = new Uint8Array(data.slice(0, frameSize));

    const uData = new Uint8Array(data.slice(frameSize, frameSize + chromaSize));

    const vData = new Uint8Array(data.slice(frameSize + chromaSize, frameSize + chromaSize * 2));

    gl.activeTexture(gl.TEXTURE0);

    gl.bindTexture(gl.TEXTURE_2D, this.yTexture);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, width, height, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, yData);

    gl.activeTexture(gl.TEXTURE1);

    gl.bindTexture(gl.TEXTURE_2D, this.uTexture);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, chromaWidth, chromaHeight, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, uData);

    gl.activeTexture(gl.TEXTURE2);

    gl.bindTexture(gl.TEXTURE_2D, this.vTexture);

    gl.texImage2D(gl.TEXTURE_2D, 0, gl.LUMINANCE, chromaWidth, chromaHeight, 0, gl.LUMINANCE, gl.UNSIGNED_BYTE, vData);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  destroy() {

    if (this.gl.isContextLost()) {
      return;
    }

    const gl = this.gl;

    gl.deleteTexture(this.yTexture);

    gl.deleteTexture(this.uTexture);

    gl.deleteTexture(this.vTexture);

    gl.deleteProgram(this.program);
  }
}
