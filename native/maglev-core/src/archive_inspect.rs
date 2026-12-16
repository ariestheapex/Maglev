use sevenz_rust2::{ArchiveReader, Password};
use serde_json::{json, Value};
use std::path::Path;

pub fn inspect_archive(path: &Path, password: &str)
    -> Result<Value, String>
{
    let reader = ArchiveReader::open(
        path, Password::from(password)
    ).map_err(|e| e.to_string())?;

    let archive = reader.archive();

    if archive.files.len() > 10000 {
        return Err("Archive entry limit exceeded".into());
    }

    let mut entries = Vec::new();
    let mut total = 0u64;

    for entry in &archive.files {
        total = total.checked_add(entry.size())
            .ok_or("Archive size overflow")?;

        entries.push(json!({
            "name": entry.name(),
            "size": entry.size(),
            "directory": entry.is_directory()
        }));
    }

    Ok(json!({
        "format": "7z",
        "entryCount": entries.len(),
        "totalSize": total,
        "entries": entries
    }))
}
