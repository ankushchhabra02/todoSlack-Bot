CREATE TABLE IF NOT EXISTS workspace_tokens (
    id INT AUTO_INCREMENT PRIMARY KEY,
    team_id VARCHAR(50) UNIQUE,
    team_name VARCHAR(255),
    bot_user_id VARCHAR(50),
    bot_token VARCHAR(300),
    raw_oauth JSON,
    installed_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);
