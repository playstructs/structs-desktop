// The index is paged newest-first and has no time-range parameter.
use super::{activity_row, parse_guild_timestamp};
use crate::mcp::guild_api::GuildPage;
use serde_json::{json, Value};
use std::future::Future;

fn stamp(row: &Value) -> Result<f64, String> {
    row["time"]
        .as_str()
        .and_then(parse_guild_timestamp)
        .map(|dt| dt.timestamp_micros() as f64 / 1000.0)
        .ok_or_else(|| "The planet index returned an undated event.".into())
}

// Locate the first page that could include the closing instant. A quiet or old
// rally can be far behind the head of the index, especially on a busy planet.
async fn first_page<F, Fut>(read: &F, end: f64) -> Result<GuildPage<Value>, String>
where
    F: Fn(u32) -> Fut,
    Fut: Future<Output = Result<GuildPage<Value>, String>>,
{
    let mut lo = 1;
    let mut page = read(1).await?;
    while page.has_more
        && page
            .items
            .last()
            .map(stamp)
            .transpose()?
            .is_some_and(|ts| ts > end)
    {
        lo = page
            .page
            .checked_add(1)
            .ok_or("Planet history exceeds the available pages.")?;
        let step = page
            .page
            .checked_mul(2)
            .ok_or("Planet history exceeds the available pages.")?;
        page = read(step).await?;
    }
    while lo < page.page {
        let mid = lo + (page.page - lo) / 2;
        let probe = read(mid).await?;
        if probe.has_more
            && probe
                .items
                .last()
                .map(stamp)
                .transpose()?
                .is_some_and(|ts| ts > end)
        {
            lo = mid + 1;
        } else {
            page = probe;
        }
    }
    Ok(page)
}

async fn read_window<F, Fut>(
    planet: &str,
    from: f64,
    to: f64,
    next: Option<u32>,
    read: F,
) -> Result<Value, String>
where
    F: Fn(u32) -> Fut,
    Fut: Future<Output = Result<GuildPage<Value>, String>>,
{
    if !from.is_finite() || !to.is_finite() || from <= 0.0 || from > to || next == Some(0) {
        return Err("Invalid rally period or history page.".into());
    }
    let page = match next {
        Some(n) => read(n).await?,
        None => first_page(&read, to).await?,
    };
    let mut rows = Vec::new();
    let mut older = false;
    for item in &page.items {
        if item["planet_id"].as_str() != Some(planet) {
            return Err("Activity belongs to a different planet.".into());
        }
        let ts = stamp(item)?;
        if ts < from {
            older = true;
            continue;
        }
        if ts > to {
            continue;
        }
        let mut row = activity_row(item, false);
        row["at_ms"] = json!(ts);
        if item["seq"].is_null() {
            return Err("The planet index returned an event without a sequence.".into());
        }
        row["event_key"] = json!([item["time"], item["seq"]]).to_string().into();
        rows.push(row);
    }
    let next_page = if page.has_more && !older {
        page.page.checked_add(1)
    } else {
        None
    };
    Ok(
        json!({ "planet_id":planet, "from_ms":from, "to_ms":to, "page":page.page, "next_page":next_page, "rows":rows }),
    )
}

#[tauri::command]
pub async fn mcp_rally_activity(
    planet_id: String,
    from_ms: f64,
    to_ms: f64,
    page: Option<u32>,
) -> Result<Value, String> {
    let planet = crate::mcp::types::PlanetId::parse(&planet_id)
        .map_err(|_| "Invalid planet ID.")?
        .to_string();
    let client = crate::mcp::cosmos_client::CosmosClient::new();
    read_window(&planet, from_ms, to_ms, page, |n| {
        client.guild.planet_activity_by_planet(&planet, n)
    })
    .await
}

#[cfg(test)]
mod tests {
    use super::*;
    #[tokio::test]
    async fn rally_period_seeks_old_activity_and_keeps_both_boundary_instants() {
        assert_eq!(stamp(&json!({"time":"1970-01-01T00:00:01.000001Z"})).unwrap(), 1000.001);
        let rows: Vec<_> = (0..160).rev().map(|i| json!({
            "planet_id":"2-18","time":chrono::DateTime::from_timestamp(1000+i/2,0).unwrap().to_rfc3339(),
            "seq":i,"category":"shield_change","detail":{}
        })).collect();
        let read = |page: u32| {
            let items = rows
                .iter()
                .skip((page as usize - 1) * 3)
                .take(3)
                .cloned()
                .collect::<Vec<_>>();
            std::future::ready(Ok(GuildPage {
                has_more: items.len() == 3,
                items,
                page,
            }))
        };
        let data = read_window("2-18", 1_002_000., 1_004_000., None, read)
            .await
            .unwrap();
        assert_eq!(data["page"], 51);
        let mut all = data["rows"].as_array().unwrap().clone();
        let mut at = data["next_page"].as_u64();
        while let Some(p) = at {
            let page = read_window("2-18", 1_002_000., 1_004_000., Some(p as u32), read)
                .await
                .unwrap();
            all.extend(page["rows"].as_array().unwrap().clone());
            at = page["next_page"].as_u64();
        }
        assert_eq!(all.len(), 6);
        assert_ne!(all[0]["event_key"], all[1]["event_key"]);
        assert_eq!(all[0]["at_ms"], 1_004_000.);
        assert_eq!(all[5]["at_ms"], 1_002_000.);
        assert!(read_window("2-19", 1_002_000., 1_004_000., None, read)
            .await
            .is_err());
        let old = read_window("2-18", 100., 200., None, read).await.unwrap();
        assert!(old["rows"].as_array().unwrap().is_empty() && old["next_page"].is_null());
    }
}
