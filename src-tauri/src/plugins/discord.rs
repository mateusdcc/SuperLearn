use presenceforge::{ipc::Opcode, AsyncDiscordIpcClient};
use serde::Deserialize;
use serde_json::{json, Value};
use std::time::Duration;
use tokio::{sync::Mutex, time::timeout};
use uuid::Uuid;

const IPC_TIMEOUT: Duration = Duration::from_secs(3);

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiscordPresenceRequest {
    application_id: String,
    activity: DiscordActivity,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct DiscordActivity {
    details: String,
    state: String,
    start_timestamp: Option<u64>,
}

#[derive(Default)]
pub struct DiscordPresence {
    connection: Mutex<Option<(String, AsyncDiscordIpcClient)>>,
}

impl DiscordPresence {
    pub async fn update(&self, request: Option<DiscordPresenceRequest>) -> Result<(), String> {
        let mut connection = self.connection.lock().await;
        let application_id = request
            .as_ref()
            .map(|request| request.application_id.as_str());
        if connection.as_ref().map(|(id, _)| id.as_str()) != application_id {
            if let Some((_, mut client)) = connection.take() {
                // Disconnecting also removes the activity if Discord is no longer responding.
                let _ = timeout(IPC_TIMEOUT, send_activity(&mut client, Value::Null)).await;
            }
        }
        let Some(request) = request else {
            return Ok(());
        };
        if !valid_application_id(&request.application_id) {
            return Err("Enter a valid Discord Application ID.".into());
        }
        let result = timeout(IPC_TIMEOUT, async {
            if connection.is_none() {
                let mut client = AsyncDiscordIpcClient::new(request.application_id.clone())
                    .await
                    .map_err(|_| "Open the Discord desktop app.".to_string())?;
                client
                    .connect()
                    .await
                    .map_err(|error| format!("Discord connection failed: {error}"))?;
                *connection = Some((request.application_id.clone(), client));
            }
            let (_, client) = connection
                .as_mut()
                .ok_or("Discord connection unavailable.")?;
            send_activity(client, activity_payload(&request.activity)).await
        })
        .await
        .unwrap_or_else(|_| Err("Discord did not respond.".into()));
        if result.is_err() {
            // A timeout or broken pipe invalidates the connection. The next update reconnects.
            *connection = None;
        }
        result
    }
}

fn valid_application_id(value: &str) -> bool {
    (17..=20).contains(&value.len())
        && value.bytes().all(|byte| byte.is_ascii_digit())
        && value.parse::<u64>().is_ok_and(|id| id > 0)
}

fn presence_line(value: &str) -> String {
    let normalized = value.split_whitespace().collect::<Vec<_>>().join(" ");
    let mut end = normalized.len().min(128);
    while !normalized.is_char_boundary(end) {
        end -= 1;
    }
    normalized[..end].to_string()
}

fn activity_payload(activity: &DiscordActivity) -> Value {
    let mut payload = json!({
        "details": presence_line(&activity.details),
        "state": presence_line(&activity.state),
    });
    if let Some(start) = activity.start_timestamp {
        payload["timestamps"] = json!({ "start": start });
    }
    payload
}

async fn send_activity(client: &mut AsyncDiscordIpcClient, activity: Value) -> Result<(), String> {
    let nonce = Uuid::new_v4().to_string();
    client
        .send_message(
            Opcode::Frame,
            &json!({
                "cmd": "SET_ACTIVITY",
                "args": { "pid": std::process::id(), "activity": activity },
                "nonce": nonce
            }),
        )
        .await
        .map_err(|error| error.to_string())?;

    loop {
        let (opcode, response) = client
            .recv_message()
            .await
            .map_err(|error| error.to_string())?;
        match opcode {
            Opcode::Ping => client
                .send_message(Opcode::Pong, &response)
                .await
                .map_err(|error| error.to_string())?,
            Opcode::Close => return Err("Discord closed the connection.".into()),
            Opcode::Frame if response["nonce"].as_str() == Some(nonce.as_str()) => {
                if response["evt"] == "ERROR" || response.get("error").is_some() {
                    let message = response["data"]["message"]
                        .as_str()
                        .unwrap_or("Check the Discord Application ID.");
                    return Err(format!("Discord rejected the activity: {message}"));
                }
                if response["cmd"] == "SET_ACTIVITY" {
                    return Ok(());
                }
                return Err("Unexpected response from Discord.".into());
            }
            _ => {}
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn validates_ids_and_truncates_unicode_lines() {
        assert!(valid_application_id("123456789012345678"));
        assert!(!valid_application_id("invalid"));
        assert!(!valid_application_id("99999999999999999999"));
        let text = format!("a{}", "🧠".repeat(40));
        assert_eq!(presence_line(&text), format!("a{}", "🧠".repeat(31)));
    }

    #[test]
    fn timestamps_are_optional() {
        let mut activity = DiscordActivity {
            details: "Editing a note".into(),
            state: "Researching with SuperLearn".into(),
            start_timestamp: Some(1_700_000_000),
        };
        assert_eq!(
            activity_payload(&activity)["timestamps"]["start"],
            1_700_000_000
        );
        activity.start_timestamp = None;
        assert!(activity_payload(&activity).get("timestamps").is_none());
    }

    #[cfg(unix)]
    #[tokio::test]
    async fn publishes_and_clears_activity_over_ipc() {
        use presenceforge::ipc::connection::PipeConfig;
        use tokio::{
            io::{AsyncReadExt, AsyncWriteExt},
            net::{UnixListener, UnixStream},
        };

        async fn read_frame(stream: &mut UnixStream) -> (u32, Value) {
            let opcode = stream.read_u32_le().await.unwrap();
            let length = stream.read_u32_le().await.unwrap();
            let mut data = vec![0; length as usize];
            stream.read_exact(&mut data).await.unwrap();
            (opcode, serde_json::from_slice(&data).unwrap())
        }

        async fn write_frame(stream: &mut UnixStream, opcode: u32, payload: Value) {
            let data = serde_json::to_vec(&payload).unwrap();
            stream.write_u32_le(opcode).await.unwrap();
            stream.write_u32_le(data.len() as u32).await.unwrap();
            stream.write_all(&data).await.unwrap();
        }

        let application_id = "1583945768832598048";
        let path = format!("/tmp/superlearn-discord-{}", Uuid::new_v4());
        let listener = UnixListener::bind(&path).unwrap();
        let server = tokio::spawn(async move {
            let (mut socket, _) = listener.accept().await.unwrap();
            let (opcode, handshake) = read_frame(&mut socket).await;
            assert_eq!(opcode, 0);
            assert_eq!(handshake["client_id"], application_id);
            write_frame(
                &mut socket,
                1,
                json!({
                    "cmd": "DISPATCH", "evt": "READY", "data": {
                        "user": { "id": "1234", "username": "tester" }
                    }
                }),
            )
            .await;

            let (opcode, update) = read_frame(&mut socket).await;
            assert_eq!(opcode, 1);
            assert_eq!(update["cmd"], "SET_ACTIVITY");
            assert_eq!(update["args"]["activity"]["details"], "Editing a note");
            assert_eq!(
                update["args"]["activity"]["timestamps"]["start"],
                1_700_000_000
            );
            write_frame(&mut socket, 3, json!({ "ping": true })).await;
            let (opcode, _) = read_frame(&mut socket).await;
            assert_eq!(opcode, 4);
            write_frame(
                &mut socket,
                1,
                json!({
                    "cmd": "SET_ACTIVITY", "nonce": update["nonce"], "data": {}
                }),
            )
            .await;

            let (_, clear) = read_frame(&mut socket).await;
            assert_eq!(clear["cmd"], "SET_ACTIVITY");
            assert!(clear["args"]["activity"].is_null());
            write_frame(
                &mut socket,
                1,
                json!({
                    "cmd": "SET_ACTIVITY", "nonce": clear["nonce"], "data": null
                }),
            )
            .await;
        });

        let mut client = AsyncDiscordIpcClient::new_with_config(
            application_id,
            Some(PipeConfig::CustomPath(path.clone())),
        )
        .await
        .unwrap();
        std::fs::remove_file(path).unwrap();
        timeout(IPC_TIMEOUT, client.connect())
            .await
            .unwrap()
            .unwrap();
        let presence = DiscordPresence {
            connection: Mutex::new(Some((application_id.into(), client))),
        };
        presence
            .update(Some(DiscordPresenceRequest {
                application_id: application_id.into(),
                activity: DiscordActivity {
                    details: "Editing a note".into(),
                    state: "Researching with SuperLearn".into(),
                    start_timestamp: Some(1_700_000_000),
                },
            }))
            .await
            .unwrap();
        presence.update(None).await.unwrap();
        assert!(presence.connection.lock().await.is_none());
        timeout(IPC_TIMEOUT, server).await.unwrap().unwrap();
    }
}
