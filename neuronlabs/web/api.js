/** All requests stay on the local workbench origin. */
export async function api(path, data) {
  let response;
  try {
    response = await fetch(
      "/" + path,
      data === undefined
        ? {}
        : {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(data),
          },
    );
  } catch {
    throw Error(
      "Cannot reach NeuronLabs. Check the local server and try again.",
    );
  }
  if (!response.headers.get("Content-Type")?.includes("application/json"))
    throw Error(
      "Unexpected response from the local server (" + response.status + ").",
    );
  const value = await response.json();
  if (!response.ok) throw Error(value.error || "Request failed");
  return value;
}
