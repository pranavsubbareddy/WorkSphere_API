class ApiResponse {
  constructor(statusCode, data, message = 'Operation successful', meta = undefined) {
    this.statusCode = statusCode;
    this.success = statusCode < 400;
    this.message = message;
    this.data = data;
    this.meta = meta;
  }

  send(res) {
    const body = {
      success: this.success,
      message: this.message,
      data: this.data === undefined ? {} : this.data,
    };
    if (this.meta) body.meta = this.meta;
    return res.status(this.statusCode).json(body);
  }

  static ok(res, data, message = 'Operation successful', meta) {
    return new ApiResponse(200, data, message, meta).send(res);
  }

  static created(res, data, message = 'Resource created successfully', meta) {
    return new ApiResponse(201, data, message, meta).send(res);
  }

  static noContent(res, message = 'Operation successful') {
    return new ApiResponse(200, {}, message).send(res);
  }
}

module.exports = ApiResponse;
