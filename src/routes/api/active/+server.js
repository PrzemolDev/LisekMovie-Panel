// "Somebody is here": the page says so at most once a minute while the person types or clicks. The time is noted in
// hooks.server.js, for signing out after a while without use.
export const POST = () => new Response(null, { status: 204 });
