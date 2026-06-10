export function getRequiredParam(c, paramName) {
    const param = c.req.param(paramName);
    if (!param) {
        throw new Error(`${paramName} is required`);
    }
    return param;
}
export function getOptionalParam(c, paramName) {
    return c.req.param(paramName);
}
