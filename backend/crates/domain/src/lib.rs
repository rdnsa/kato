//! KATO domain layer.
//!
//! Holds the entities of the toilet-report workflow (tickets, assignments, toilets, staff,
//! supervisors) and the business rules from the system proposal (BR-xx references in docs).
//! Nothing here performs I/O; the application layer feeds in time and data and persists results.

pub mod assignment;
pub mod error;
pub mod event;
pub mod ids;
pub mod issue;
pub mod phone;
pub mod settings;
pub mod staff;
pub mod supervisor;
pub mod ticket;
pub mod toilet;

pub use assignment::{Assignment, AssignmentStatus};
pub use error::{DomainError, ValidationError};
pub use event::{Actor, TicketEvent, TicketEventKind};
pub use ids::{AreaId, AssignmentId, PhotoId, StaffId, SupervisorId, TicketId, ToiletId};
pub use issue::IssueCategory;
pub use phone::PhoneNumber;
pub use settings::{MessageTemplates, OperationalSettings};
pub use staff::Staff;
pub use supervisor::{Email, Supervisor};
pub use ticket::{EscalationReason, NewTicket, ReportDescription, Ticket, TicketStatus};
pub use toilet::{Area, Toilet, ToiletDetails, ToiletKind, location_label};
