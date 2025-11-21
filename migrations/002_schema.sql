CREATE TABLE members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  slack_user_id VARCHAR(50) UNIQUE,
  display_name VARCHAR(255)
);

CREATE TABLE teams (
  id INT AUTO_INCREMENT PRIMARY KEY,
  team_name VARCHAR(100) UNIQUE
);

CREATE TABLE team_members (
  id INT AUTO_INCREMENT PRIMARY KEY,
  team_id INT,
  member_id INT,
  UNIQUE KEY (team_id, member_id)
);

CREATE TABLE tasks (
  id INT AUTO_INCREMENT PRIMARY KEY,
  title VARCHAR(500),
  assigned_member_id INT,
  created_by VARCHAR(50),
  status ENUM("pending","done") DEFAULT "pending",
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  completed_at TIMESTAMP NULL
);
